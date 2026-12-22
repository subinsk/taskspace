import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { Mutation, MutationResult } from '../../shared/sync';
import { sanitizeTitle, validateUrl } from '../../shared/sanitize';
import { db } from '../../data/drizzle';
import { workspaces, processedIntents, groups, tabs } from '../../data/schema';
import { nextTabOrder } from '../../data/tabOrder';
import { eq, inArray, and, gt } from 'drizzle-orm';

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

/** Reject changes to a tab that belongs to someone else. */
async function requireOwnTab(tx: Tx, tab: { id: string; group_id: string }, userId: string): Promise<void> {
    const [owned] = await tx.select({ id: groups.id }).from(groups)
        .innerJoin(workspaces, eq(groups.workspace_id, workspaces.id))
        .where(and(eq(groups.id, tab.group_id), eq(workspaces.user_id, userId)));
    if (!owned) failMutation(tab.id, 'Tab not found');
}

export const handleMutations = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const mutations: Mutation[] = req.body.mutations;
        const results: MutationResult[] = [];
        if (!Array.isArray(mutations)) {
            return res.status(400).json({ error: 'mutations must be a list' });
        }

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
                    const [grp] = await tx.select().from(groups).where(eq(groups.id, groupId));
                    if (!grp) {
                        failMutation(mutation.entityId, 'Group not found');
                    }
                    const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, grp.workspace_id));
                    if (!ws || ws.user_id !== userId) {
                        failMutation(mutation.entityId, 'Workspace not found or access denied');
                    }
                    await tx.insert(tabs).values({
                        id: mutation.entityId,
                        group_id: groupId,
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
                    if (!current) {
                        failMutation(tabId, 'Tab not found');
                    }
                    await requireOwnTab(tx, current!, userId);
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
                    const [grp] = await tx.select().from(groups).where(eq(groups.id, tab.group_id));
                    if (!grp) {
                        // Group deleted (cascade would have removed tab, but handle defensively)
                        failMutation(tabId, 'Parent group not found');
                    }
                    const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, grp.workspace_id));
                    if (!ws || ws.user_id !== userId) {
                        failMutation(tabId, 'Access denied');
                    }
                    await tx.delete(tabs).where(eq(tabs.id, tabId));
                } else if (mutation.type === 'CREATE_GROUP') {
                    const workspaceId = mutation.payload?.workspaceId;
                    if (!workspaceId) {
                        failMutation(mutation.entityId, 'Missing workspaceId');
                    }
                    const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId));
                    if (!ws || ws.user_id !== userId) {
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
                    const [grp] = await tx.select().from(groups).where(eq(groups.id, groupId));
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
                    const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, grp.workspace_id));
                    if (!ws || ws.user_id !== userId) {
                        failMutation(groupId, 'Access denied');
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
                        const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, grp.workspace_id));
                        if (!ws || ws.user_id !== userId) {
                            failMutation(groupId, 'Access denied');
                        }
                        await tx.delete(groups).where(eq(groups.id, groupId));
                    }
                } else if (mutation.type === 'UPDATE_WORKSPACE') {
                    const workspaceId = mutation.entityId;
                    const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId));
                    if (!ws || ws.user_id !== userId) {
                        failMutation(workspaceId, 'Workspace not found or access denied');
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
                        if (ws.user_id !== userId) {
                            failMutation(workspaceId, 'Access denied');
                        }
                        await tx.delete(workspaces).where(eq(workspaces.id, workspaceId));
                    }
                } else if (mutation.type === 'MOVE_TAB') {
                    const tabId = mutation.entityId;
                    const targetGroupId = mutation.payload?.groupId;
                    if (!targetGroupId) {
                        failMutation(tabId, 'Missing target groupId');
                    }
                    const [tab] = await tx.select().from(tabs).where(eq(tabs.id, tabId));
                    if (!tab) {
                        failMutation(tabId, 'Tab not found');
                    }
                    await requireOwnTab(tx, tab, userId);
                    const [targetGrp] = await tx.select().from(groups).where(eq(groups.id, targetGroupId));
                    if (!targetGrp) {
                        failMutation(tabId, 'Target group not found');
                    }
                    const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, targetGrp.workspace_id));
                    if (!ws || ws.user_id !== userId) {
                        failMutation(tabId, 'Access denied');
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

// FIX #6: Implement pullDelta for multi-device sync
export const pullDelta = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const since = req.query.since ? parseInt(req.query.since as string) : 0;
        const sinceDate = new Date(since);

        console.log(`[PULL_DELTA] User ${userId} pulling changes since ${sinceDate.toISOString()}`);

        // When since=0 fetch everything; otherwise only rows updated after the timestamp.
        // Always fetch all workspaces so we have the full set of workspace IDs for the joins below.
        const userWorkspaces = await db
            .select()
            .from(workspaces)
            .where(
                since > 0
                    ? and(eq(workspaces.user_id, userId), gt(workspaces.updated_at, sinceDate))
                    : eq(workspaces.user_id, userId)
            );

        // We need ALL workspace IDs (not just updated ones) to scope group/tab queries correctly.
        // Fetch the full set of workspace IDs for this user.
        const allUserWorkspaceIds = since > 0
            ? (await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.user_id, userId))).map(w => w.id)
            : userWorkspaces.map(w => w.id);

        const workspaceIds = userWorkspaces.map(w => w.id);

        // Fetch groups updated after 'since' that belong to any of this user's workspaces
        let userGroups: any[] = [];
        if (allUserWorkspaceIds.length > 0) {
            userGroups = await db
                .select()
                .from(groups)
                .where(
                    since > 0
                        ? and(inArray(groups.workspace_id, allUserWorkspaceIds), gt(groups.updated_at, sinceDate))
                        : inArray(groups.workspace_id, allUserWorkspaceIds)
                );
        }

        // We need ALL group IDs to scope tab queries; fetch them when filtering by since
        let allGroupIds: string[];
        if (since > 0 && allUserWorkspaceIds.length > 0) {
            const allGroups = await db.select({ id: groups.id }).from(groups).where(inArray(groups.workspace_id, allUserWorkspaceIds));
            allGroupIds = allGroups.map(g => g.id);
        } else {
            allGroupIds = userGroups.map(g => g.id);
        }

        // Fetch tabs updated after 'since' that belong to any of this user's groups
        let userTabs: any[] = [];
        if (allGroupIds.length > 0) {
            userTabs = await db
                .select()
                .from(tabs)
                .where(
                    since > 0
                        ? and(inArray(tabs.group_id, allGroupIds), gt(tabs.updated_at, sinceDate))
                        : inArray(tabs.group_id, allGroupIds)
                );
        }

        void workspaceIds; // used above; suppress unused warning

        console.log(`[PULL_DELTA] Returning ${userWorkspaces.length} workspaces, ${userGroups.length} groups, ${userTabs.length} tabs`);

        res.json({
            changes: {
                workspaces: userWorkspaces,
                groups: userGroups,
                tabs: userTabs
            },
            timestamp: Date.now()
        });
    } catch (error) {
        console.error('[PULL_DELTA] Error:', error);
        res.status(500).json({ error: 'Pull delta failed' });
    }
};
