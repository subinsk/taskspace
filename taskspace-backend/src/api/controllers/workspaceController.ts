import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { HttpError } from '../errors';
import { param, requireGroup, requireOwnSpace, requireSpace, requireSpaceTitle, requireTitle } from '../params';
import { db } from '../../data/drizzle';
import { canOpen, findGroup } from '../../data/access';
import { rememberTab } from '../../data/history';
import { groups, tabs, workspaceMembers, workspaces } from '../../data/schema';
import { nextTabOrder } from '../../data/tabOrder';
import { and, asc, eq, exists, getTableColumns, max } from 'drizzle-orm';

const isShared = exists(db.select({ id: workspaceMembers.user_id }).from(workspaceMembers).where(eq(workspaceMembers.workspace_id, workspaces.id)));

export const getWorkspaces = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const result = await db.select({ ...getTableColumns(workspaces), shared: isShared.mapWith(Boolean) }).from(workspaces)
        .where(canOpen(userId)).orderBy(asc(workspaces.order_index), asc(workspaces.id));
    res.json(result.map((space) => ({ ...space, owned: space.user_id === userId })));
};

export const createWorkspace = async (req: AuthRequest, res: Response) => {
    const { title, order_index } = req.body ?? {};
    const name = title ? requireSpaceTitle(title) : 'Untitled';

    const { workspace, group } = await db.transaction(async (tx) => {
        const [{ last }] = await tx.select({ last: max(workspaces.order_index) }).from(workspaces).where(eq(workspaces.user_id, req.user!.id));
        const [workspace] = await tx.insert(workspaces)
            .values({ user_id: req.user!.id, title: name, order_index: order_index ?? (last ?? -1) + 1 }).returning();
        const [group] = await tx.insert(groups).values({ workspace_id: workspace.id, title: 'Untitled', order_index: 0 }).returning();
        return { workspace, group };
    });
    res.status(201).json({ ...workspace, owned: true, shared: false, defaultGroupId: group.id });
};

export const renameWorkspace = async (req: AuthRequest, res: Response) => {
    const space = await requireOwnSpace(req);
    const title = requireSpaceTitle(req.body?.title);
    await db.update(workspaces).set({ title, version: space.version + 1, updated_at: new Date() }).where(eq(workspaces.id, space.id));
    res.json({ id: space.id, title });
};

export const deleteWorkspace = async (req: AuthRequest, res: Response) => {
    const space = await requireOwnSpace(req);
    await db.delete(workspaces).where(eq(workspaces.id, space.id)); // its groups, tabs, links and notes go with it
    res.status(204).send();
};

export const getWorkspaceGroups = async (req: AuthRequest, res: Response) => {
    const space = await requireSpace(req);
    res.json(await db.select({ id: groups.id, title: groups.title }).from(groups)
        .where(eq(groups.workspace_id, space.id)).orderBy(asc(groups.order_index), asc(groups.id)));
};

export const createGroup = async (req: AuthRequest, res: Response) => {
    const space = await requireSpace(req);
    const { title, order_index } = req.body ?? {};
    const name = title ? requireTitle(title) : 'New group';
    const [created] = await db.insert(groups).values({
        workspace_id: space.id,
        title: name,
        order_index: order_index ?? (await db.$count(groups, eq(groups.workspace_id, space.id))),
    }).returning();
    res.status(201).json(created);
};

export const renameGroup = async (req: AuthRequest, res: Response) => {
    const { group } = await requireGroup(req);
    const title = requireTitle(req.body?.title);
    await db.update(groups).set({ title, version: group.version + 1, updated_at: new Date() }).where(eq(groups.id, group.id));
    res.json({ id: group.id, title });
};

export const deleteGroup = async (req: AuthRequest, res: Response) => {
    const { group, space } = await requireGroup(req);
    // It would delete everyone else's tabs in it too
    if (space.user_id !== req.user!.id) throw new HttpError(403, 'Only the owner of this space can delete groups');
    await db.delete(groups).where(eq(groups.id, group.id));
    res.status(204).send();
};

export const getWorkspaceTree = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const space = await requireSpace(req);

    const [groupsList, ownTabs, [{ shared }]] = await Promise.all([
        db.select().from(groups).where(eq(groups.workspace_id, space.id)).orderBy(asc(groups.order_index), asc(groups.id)),
        db.select({
            id: tabs.id, title: tabs.title, url: tabs.url, favicon: tabs.favicon, order_index: tabs.order_index, group_id: tabs.group_id,
        }).from(tabs).innerJoin(groups, eq(tabs.group_id, groups.id))
            .where(and(eq(groups.workspace_id, space.id), eq(tabs.user_id, userId)))
            .orderBy(asc(tabs.order_index), asc(tabs.id)),
        db.select({ shared: isShared.mapWith(Boolean) }).from(workspaces).where(eq(workspaces.id, space.id)),
    ]);

    const tabsByGroup = new Map<string, object[]>(groupsList.map((g) => [g.id, []]));
    for (const { group_id, ...tab } of ownTabs) tabsByGroup.get(group_id)?.push(tab);

    res.json({
        workspace: { id: space.id, title: space.title, owned: space.user_id === userId, shared },
        groups: groupsList.map((g) => ({ id: g.id, title: g.title, tabs: tabsByGroup.get(g.id) })),
    });
};

export const createTab = async (req: AuthRequest, res: Response) => {
    const { group } = await requireGroup(req);
    const { title, url, favicon } = req.body ?? {};
    const [created] = await db.insert(tabs).values({
        group_id: group.id,
        user_id: req.user!.id,
        title: title || 'Untitled',
        url: url || '#',
        favicon: favicon ?? null,
        order_index: await nextTabOrder(db, group.id),
    }).returning();
    res.status(201).json(created);
};

/** One of the signed-in person's own tabs, in the space in the address. */
async function requireTab(req: AuthRequest) {
    const space = await requireSpace(req);
    const [found] = await db.select({ tab: tabs }).from(tabs).innerJoin(groups, eq(tabs.group_id, groups.id))
        .where(and(eq(tabs.id, param(req, 'tabId')), eq(tabs.user_id, req.user!.id), eq(groups.workspace_id, space.id)));
    if (!found) throw new HttpError(404, 'Tab not found');
    return found.tab;
}

export const updateTab = async (req: AuthRequest, res: Response) => {
    const tab = await requireTab(req);
    const { group_id, title, url, favicon, order_index } = req.body ?? {};

    const updates: Partial<typeof tabs.$inferInsert> = {};
    if (group_id !== undefined && group_id !== tab.group_id) {
        // The target may be in another space the user can open
        if (!(await findGroup(db, group_id, req.user!.id))) throw new HttpError(404, 'Target group not found');
        updates.group_id = group_id;
        updates.order_index = await nextTabOrder(db, group_id);
    }
    if (title !== undefined) updates.title = title;
    if (url !== undefined) updates.url = url;
    if (favicon !== undefined) updates.favicon = favicon;
    if (Number.isInteger(order_index)) updates.order_index = order_index;
    if (Object.keys(updates).length === 0) return void res.json(tab);

    const [updated] = await db.update(tabs)
        .set({ ...updates, version: tab.version + 1, updated_at: new Date() })
        .where(eq(tabs.id, tab.id)).returning();
    if (!updated) throw new HttpError(404, 'Tab not found'); // closed in the browser meanwhile
    res.json(updated);
};

export const deleteTab = async (req: AuthRequest, res: Response) => {
    const tab = await requireTab(req);
    await db.transaction(async (tx) => {
        await rememberTab(tx, tab);
        await tx.delete(tabs).where(eq(tabs.id, tab.id));
    });
    res.status(204).send();
};
