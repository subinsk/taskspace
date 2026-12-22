import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { db } from '../../data/drizzle';
import { workspaces, groups, tabs } from '../../data/schema';
import { nextTabOrder } from '../../data/tabOrder';
import { and, eq, asc, inArray } from 'drizzle-orm';

/** Normalize Express param to string (params can be string | string[]). */
function param(req: AuthRequest, key: string): string {
  const v = req.params[key];
  return (Array.isArray(v) ? v[0] : v) ?? '';
}

export const getWorkspaces = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const result = await db.select().from(workspaces).where(eq(workspaces.user_id, userId)).orderBy(asc(workspaces.order_index));
        res.json(result);
    } catch (error) {
        console.error('Error fetching workspaces:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const createWorkspace = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const { title, order_index } = req.body;

        const [workspace] = await db.insert(workspaces).values({
            user_id: userId,
            title: title || 'Untitled',
            order_index: order_index ?? 0
        }).returning();

        if (!workspace) {
            return res.status(500).json({ error: 'Failed to create workspace' });
        }

        const [defaultGroup] = await db.insert(groups).values({
            workspace_id: workspace.id,
            title: 'Untitled',
            order_index: 0
        }).returning();

        res.status(201).json({
            ...workspace,
            defaultGroupId: defaultGroup?.id ?? null
        });
    } catch (error) {
        console.error('Error creating workspace:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const getWorkspaceGroups = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const workspaceId = param(req, 'workspaceId');

        const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
        if (!workspace || workspace.user_id !== userId) {
            return res.status(404).json({ error: 'Workspace not found' });
        }

        const groupsList = await db.select().from(groups).where(eq(groups.workspace_id, workspaceId)).orderBy(asc(groups.order_index));

        const tree = groupsList.map((g) => ({
            id: g.id,
            title: g.title,
        }));

        res.json(tree);
    } catch (error) {
        console.error('Error fetching workspace groups:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const createGroup = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const workspaceId = param(req, 'workspaceId');
        const { title, order_index } = req.body;

        const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
        if (!workspace || workspace.user_id !== userId) {
            return res.status(404).json({ error: 'Workspace not found' });
        }

        const existing = await db.select().from(groups).where(eq(groups.workspace_id, workspaceId));
        const order = order_index ?? existing.length;

        const [created] = await db.insert(groups).values({
            workspace_id: workspaceId,
            title: title || 'New group',
            order_index: order,
        }).returning();

        res.status(201).json(created);
    } catch (error) {
        console.error('Error creating group:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const getWorkspaceTree = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const workspaceId = param(req, 'workspaceId');

        const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
        if (!workspace || workspace.user_id !== userId) {
            return res.status(404).json({ error: 'Workspace not found' });
        }

        const groupsList = await db.select().from(groups).where(eq(groups.workspace_id, workspaceId)).orderBy(asc(groups.order_index));
        const groupIds = groupsList.map((g) => g.id);
        const allTabs = groupIds.length
            ? await db.select().from(tabs).where(inArray(tabs.group_id, groupIds)).orderBy(asc(tabs.order_index), asc(tabs.id))
            : [];

        const tabsByGroupId = new Map<string, typeof allTabs>();
        for (const t of allTabs) {
            const list = tabsByGroupId.get(t.group_id) ?? [];
            list.push(t);
            tabsByGroupId.set(t.group_id, list);
        }

        const tree = {
            workspace: { id: workspace.id, title: workspace.title },
            groups: groupsList.map((g) => ({
                id: g.id,
                title: g.title,
                tabs: (tabsByGroupId.get(g.id) ?? []).map((t) => ({
                    id: t.id,
                    title: t.title,
                    url: t.url,
                    favicon: t.favicon,
                    order_index: t.order_index,
                })),
            })),
        };

        res.json(tree);
    } catch (error) {
        console.error('Error fetching workspace tree:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const createTab = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const workspaceId = param(req, 'workspaceId');
        const groupId = param(req, 'groupId');
        const { title, url, favicon } = req.body;

        const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
        if (!workspace || workspace.user_id !== userId) {
            return res.status(404).json({ error: 'Workspace not found' });
        }
        const [group] = await db.select().from(groups).where(eq(groups.id, groupId));
        if (!group || group.workspace_id !== workspaceId) {
            return res.status(404).json({ error: 'Group not found' });
        }

        const result = await db.insert(tabs).values({
            group_id: groupId,
            title: title || 'Untitled',
            url: url || '#',
            favicon: favicon ?? null,
            order_index: await nextTabOrder(db, groupId),
        }).returning();

        res.status(201).json(result[0]);
    } catch (error) {
        console.error('Error creating tab:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const updateTab = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const workspaceId = param(req, 'workspaceId');
        const tabId = param(req, 'tabId');
        const { group_id, title, url, favicon, order_index } = req.body;

        const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
        if (!workspace || workspace.user_id !== userId) {
            return res.status(404).json({ error: 'Workspace not found' });
        }
        const groupsList = await db.select().from(groups).where(eq(groups.workspace_id, workspaceId));
        const validGroupIds = new Set(groupsList.map((g) => g.id));

        const [tab] = await db.select().from(tabs).where(eq(tabs.id, tabId));
        if (!tab || !validGroupIds.has(tab.group_id)) {
            return res.status(404).json({ error: 'Tab not found' });
        }

        const updates: Partial<typeof tabs.$inferInsert> = {};
        if (group_id !== undefined && group_id !== tab.group_id) {
            // The target may be in another of the user's spaces
            const [target] = await db.select({ id: groups.id }).from(groups)
                .innerJoin(workspaces, eq(groups.workspace_id, workspaces.id))
                .where(and(eq(groups.id, group_id), eq(workspaces.user_id, userId)));
            if (!target) return res.status(404).json({ error: 'Target group not found' });
            updates.group_id = group_id;
            updates.order_index = await nextTabOrder(db, group_id);
        }
        if (title !== undefined) updates.title = title;
        if (url !== undefined) updates.url = url;
        if (favicon !== undefined) updates.favicon = favicon;
        if (Number.isInteger(order_index)) updates.order_index = order_index;

        if (Object.keys(updates).length === 0) {
            return res.json(tab);
        }

        const [updated] = await db.update(tabs)
            .set({ ...updates, version: tab.version + 1, updated_at: new Date() })
            .where(eq(tabs.id, tabId)).returning();
        res.json(updated);
    } catch (error) {
        console.error('Error updating tab:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const deleteGroup = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const workspaceId = param(req, 'workspaceId');
        const groupId = param(req, 'groupId');

        const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
        if (!workspace || workspace.user_id !== userId) {
            return res.status(404).json({ error: 'Workspace not found' });
        }

        const [group] = await db.select().from(groups).where(eq(groups.id, groupId));
        if (!group || group.workspace_id !== workspaceId) {
            return res.status(404).json({ error: 'Group not found' });
        }

        // Tabs are deleted by cascade (FK: group_id → groups.id ON DELETE CASCADE)
        await db.delete(groups).where(eq(groups.id, groupId));
        res.status(204).send();
    } catch (error) {
        console.error('Error deleting group:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const deleteTab = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const workspaceId = param(req, 'workspaceId');
        const tabId = param(req, 'tabId');

        const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
        if (!workspace || workspace.user_id !== userId) {
            return res.status(404).json({ error: 'Workspace not found' });
        }
        const groupsList = await db.select().from(groups).where(eq(groups.workspace_id, workspaceId));
        const validGroupIds = new Set(groupsList.map((g) => g.id));

        const [tab] = await db.select().from(tabs).where(eq(tabs.id, tabId));
        if (!tab || !validGroupIds.has(tab.group_id)) {
            return res.status(404).json({ error: 'Tab not found' });
        }

        await db.delete(tabs).where(eq(tabs.id, tabId));
        res.status(204).send();
    } catch (error) {
        console.error('Error deleting tab:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};
