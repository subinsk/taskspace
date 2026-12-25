import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { Mutation, MutationResult } from '../../shared/sync';
import { sanitizeTitle, validateUrl } from '../../shared/sanitize';
import { db } from '../../data/drizzle';
import { workspaces, processedIntents, groups, tabs } from '../../data/schema';
import { canOpen, findGroup, findSpace } from '../../data/access';
import { rememberTab } from '../../data/history';
import { nextTabOrder } from '../../data/tabOrder';
import { isReserved } from '../params';
import { eq, and, getTableColumns, gt } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

// FIX #9: Throw to rollback transaction on first failure (all-or-nothing)
function failMutation(entityId: string, error: string, conflict?: any): never {
    const err: any = new Error(error);
    err.entityId = entityId;
    err.conflict = conflict;
    err.statusCode = 409;
    throw err;
}

/**
 * Clients retry server errors but drop refused changes, so a change that can never succeed must not look like a
 * server error: it would block everything queued behind it.
 */
function failureStatus(error: any): number {
    const { code = '', constraint = '' } = error?.cause ?? error ?? {};
    // The same change arrived twice at once and the other copy won: a resend will be recognised
    if (constraint === 'processed_intents_pkey') return 503;
    const refused = /^2[23]/.test(code); // Postgres: invalid data, or a broken constraint
    return refused || error instanceof TypeError ? 422 : 503;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A space the user owns. Renaming or deleting it, and deleting its groups, is not for people it is shared with. */
async function requireOwnSpace(tx: Tx, entityId: string, spaceId: string, userId: string) {
    const space = await findSpace(tx, spaceId, userId);
    if (!space) failMutation(entityId, 'Workspace not found or access denied');
    if (space.user_id !== userId) failMutation(entityId, 'Only the owner of this space can do that');
    return space;
}

/** Tabs are private, so these changes concern nobody else. */
const OWN_TABS = ['ADD_TAB', 'UPDATE_TAB', 'REMOVE_TAB', 'MOVE_TAB'];

export const handleMutations = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const mutations: Mutation[] = req.body.mutations;
        const results: MutationResult[] = [];
        if (!Array.isArray(mutations)) {
            return res.status(400).json({ error: 'mutations must be a list' });
        }
        if (mutations.every((m) => OWN_TABS.includes(m?.type))) res.locals.changes = 'tabs';

        await db.transaction(async (tx) => {
            for (const mutation of mutations) {
                // Idempotency Check
                if (mutation.intentId) {
                    const processed = await tx.select().from(processedIntents).where(eq(processedIntents.intent_id, mutation.intentId));
                    if (processed.length > 0) {
                        console.log(`Skipping duplicate intent: ${mutation.intentId}`);
                        results.push({
                            success: true,
                            entityId: mutation.entityId,
                            newVersion: mutation.version
                        });
                        continue;
                    }
                }

                let success = true;
                let newVersion = mutation.version + 1;

                if (mutation.type === 'CREATE_WORKSPACE') {
                    if (isReserved(mutation.payload.title)) failMutation(mutation.entityId, 'Reserved name');
                    await tx.insert(workspaces).values({
                        id: mutation.entityId,
                        user_id: userId,
                        title: sanitizeTitle(mutation.payload.title),
                        order_index: mutation.payload.order || 0,
                        version: 1,
                        updated_at: new Date()
                    });
                } else if (mutation.type === 'ADD_TAB') {
                    const groupId = mutation.payload?.groupId;
                    if (!groupId) {
                        failMutation(mutation.entityId, 'Missing groupId');
                    }
                    if (!(await findGroup(tx, groupId, userId))) {
                        failMutation(mutation.entityId, 'Group not found');
                    }
                    await tx.insert(tabs).values({
                        id: mutation.entityId,
                        group_id: groupId,
                        user_id: userId,
                        title: sanitizeTitle(mutation.payload.title),
                        url: validateUrl(mutation.payload.url),
                        favicon: mutation.payload.favIconUrl ?? null,
                        order_index: await nextTabOrder(tx, groupId),
                        version: 1,
                        updated_at: new Date()
                    });
                } else if (mutation.type === 'UPDATE_TAB') {
                    const tabId = mutation.entityId;
                    const [current] = await tx.select().from(tabs).where(eq(tabs.id, tabId));
                    if (current?.user_id !== userId) {
                        failMutation(tabId, 'Tab not found');
                    }
                    if (current!.version !== mutation.version) {
                        failMutation(
                            tabId,
                            'Version conflict - data was modified by another client',
                            { id: current!.id, version: current!.version, updatedAt: current!.updated_at?.getTime() || Date.now() }
                        );
                    }
                    const payload = mutation.payload || {};
                    const updates: Record<string, unknown> = {};
                    if (payload.title != null) updates.title = sanitizeTitle(payload.title);
                    if (payload.url != null) updates.url = validateUrl(payload.url);
                    if (payload.favIconUrl != null) updates.favicon = payload.favIconUrl;
                    updates.version = current!.version + 1;
                    updates.updated_at = new Date();
                    if (Object.keys(updates).length > 0) {
                        await tx.update(tabs).set(updates).where(eq(tabs.id, tabId));
                    }
                    newVersion = current!.version + 1;
                } else if (mutation.type === 'REMOVE_TAB') {
                    const tabId = mutation.entityId;
                    const [tab] = await tx.select().from(tabs).where(eq(tabs.id, tabId));
                    if (!tab) {
                        // Tab already deleted — idempotent success
                        results.push({ success: true, entityId: tabId });
                        if (mutation.intentId) {
                            await tx.insert(processedIntents).values({ intent_id: mutation.intentId, user_id: userId });
                        }
                        continue;
                    }
                    if (tab.user_id !== userId) {
                        failMutation(tabId, 'Access denied');
                    }
                    await rememberTab(tx, tab);
                    await tx.delete(tabs).where(eq(tabs.id, tabId));
                } else if (mutation.type === 'CREATE_GROUP') {
                    const workspaceId = mutation.payload?.workspaceId;
                    if (!workspaceId) {
                        failMutation(mutation.entityId, 'Missing workspaceId');
                    }
                    if (!(await findSpace(tx, workspaceId, userId))) {
                        failMutation(mutation.entityId, 'Workspace not found or access denied');
                    }
                    await tx.insert(groups).values({
                        id: mutation.entityId,
                        workspace_id: workspaceId,
                        title: sanitizeTitle(mutation.payload.title),
                        order_index: mutation.payload.order ?? 0,
                        version: 1,
                        updated_at: new Date(),
                    });
                } else if (mutation.type === 'UPDATE_GROUP') {
                    const groupId = mutation.entityId;
                    const grp = (await findGroup(tx, groupId, userId))?.group;
                    if (!grp) {
                        failMutation(groupId, 'Group not found');
                    }
                    if (grp!.version !== mutation.version) {
                        failMutation(
                            groupId,
                            'Version conflict - data was modified by another client',
                            { id: grp!.id, version: grp!.version, updatedAt: grp!.updated_at?.getTime() || Date.now() }
                        );
                    }
                    const updates: Record<string, unknown> = { updated_at: new Date() };
                    if (mutation.payload?.title != null) updates.title = sanitizeTitle(mutation.payload.title);
                    if (mutation.payload?.order != null) updates.order_index = mutation.payload.order;
                    updates.version = grp.version + 1;
                    await tx.update(groups).set(updates).where(eq(groups.id, groupId));
                    newVersion = grp.version + 1;
                } else if (mutation.type === 'DELETE_GROUP') {
                    const groupId = mutation.entityId;
                    const [grp] = await tx.select().from(groups).where(eq(groups.id, groupId));
                    if (grp) {
                        await requireOwnSpace(tx, groupId, grp.workspace_id, userId);
                        await tx.delete(groups).where(eq(groups.id, groupId));
                    }
                } else if (mutation.type === 'UPDATE_WORKSPACE') {
                    const workspaceId = mutation.entityId;
                    const ws = await requireOwnSpace(tx, workspaceId, workspaceId, userId);
                    if (mutation.payload?.title != null && (isReserved(ws.title) || isReserved(mutation.payload.title))) {
                        failMutation(workspaceId, 'Reserved name');
                    }
                    if (ws!.version !== mutation.version) {
                        failMutation(
                            workspaceId,
                            'Version conflict - data was modified by another client',
                            { id: ws!.id, version: ws!.version, updatedAt: ws!.updated_at?.getTime() || Date.now() }
                        );
                    }
                    const updates: Record<string, unknown> = { updated_at: new Date() };
                    if (mutation.payload?.title != null) updates.title = sanitizeTitle(mutation.payload.title);
                    if (mutation.payload?.order != null) updates.order_index = mutation.payload.order;
                    updates.version = ws.version + 1;
                    await tx.update(workspaces).set(updates).where(eq(workspaces.id, workspaceId));
                    newVersion = ws.version + 1;
                } else if (mutation.type === 'DELETE_WORKSPACE') {
                    const workspaceId = mutation.entityId;
                    const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId));
                    if (ws) {
                        await requireOwnSpace(tx, workspaceId, workspaceId, userId);
                        if (isReserved(ws.title)) failMutation(workspaceId, 'The Unsaved space cannot be deleted');
                        await tx.delete(workspaces).where(eq(workspaces.id, workspaceId));
                    }
                } else if (mutation.type === 'MOVE_TAB') {
                    const tabId = mutation.entityId;
                    const targetGroupId = mutation.payload?.groupId;
                    if (!targetGroupId) {
                        failMutation(tabId, 'Missing target groupId');
                    }
                    const [tab] = await tx.select().from(tabs).where(eq(tabs.id, tabId));
                    if (tab?.user_id !== userId) {
                        failMutation(tabId, 'Tab not found');
                    }
                    if (!(await findGroup(tx, targetGroupId, userId))) {
                        failMutation(tabId, 'Target group not found');
                    }
                    await tx.update(tabs).set({
                        group_id: targetGroupId,
                        order_index: mutation.payload?.order ?? 0,
                        updated_at: new Date(),
                        version: tab.version + 1,
                    }).where(eq(tabs.id, tabId));
                    newVersion = tab.version + 1;
                } else {
                    console.warn(`Unknown mutation type: ${(mutation as any).type}`);
                }

                if (mutation.intentId) {
                    await tx.insert(processedIntents).values({
                        intent_id: mutation.intentId,
                        user_id: userId
                    });
                }

                results.push({
                    success,
                    entityId: mutation.entityId,
                    newVersion
                });
            }
        });

        res.json({ results, timestamp: Date.now() });
    } catch (error: any) {
        if (error?.statusCode === 409) {
            res.status(409).json({
                error: error.message,
                entityId: error.entityId,
                conflict: error.conflict
            });
            return;
        }
        console.error('Sync error:', error);
        const status = failureStatus(error);
        res.status(status).json({ error: status === 422 ? 'Invalid change' : 'Sync failed' });
    }
};

/** Everything the user can open, with only their own tabs. `since` (ms) limits it to rows changed after that moment. */
export const pullDelta = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const since = parseInt(String(req.query.since ?? ''), 10) || 0;
    const newer = (column: AnyPgColumn) => (since > 0 ? gt(column, new Date(since)) : undefined);

    const [userWorkspaces, userGroups, userTabs] = await Promise.all([
        db.select().from(workspaces).where(and(canOpen(userId), newer(workspaces.updated_at))),
        db.select(getTableColumns(groups)).from(groups).innerJoin(workspaces, eq(groups.workspace_id, workspaces.id))
            .where(and(canOpen(userId), newer(groups.updated_at))),
        db.select().from(tabs).where(and(eq(tabs.user_id, userId), newer(tabs.updated_at))),
    ]);
    res.json({
        changes: { workspaces: userWorkspaces, groups: userGroups, tabs: userTabs },
        timestamp: Date.now(),
    });
};
