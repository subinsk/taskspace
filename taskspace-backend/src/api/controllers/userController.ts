import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { db } from '../../data/drizzle';
import { workspaces, groups, userActiveContext } from '../../data/schema';
import { eq, and } from 'drizzle-orm';

const UNSAVED_WORKSPACE_TITLE = 'Unsaved';
const UNTITLED_GROUP_TITLE = 'Untitled';

export const getUngroupedContext = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;

        let [workspace] = await db.select().from(workspaces).where(
            and(eq(workspaces.user_id, userId), eq(workspaces.title, UNSAVED_WORKSPACE_TITLE))
        );

        if (!workspace) {
            [workspace] = await db.insert(workspaces).values({
                user_id: userId,
                title: UNSAVED_WORKSPACE_TITLE,
                order_index: -1,
            }).returning();
        }

        // Unsaved workspace has groups named "Untitled" (can have multiple)
        let [group] = await db.select().from(groups).where(
            and(eq(groups.workspace_id, workspace.id), eq(groups.title, UNTITLED_GROUP_TITLE))
        );

        if (!group) {
            [group] = await db.insert(groups).values({
                workspace_id: workspace.id,
                title: UNTITLED_GROUP_TITLE,
                order_index: 0,
            }).returning();
        }

        res.json({
            workspaceId: workspace.id,
            groupId: group.id,
        });
    } catch (error) {
        console.error('Error getting ungrouped context:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const getActiveContext = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;

        const [row] = await db.select().from(userActiveContext).where(eq(userActiveContext.user_id, userId));

        if (!row) {
            return res.json({ workspaceId: null, groupId: null });
        }

        res.json({
            workspaceId: row.workspace_id,
            groupId: row.group_id,
        });
    } catch (error) {
        console.error('Error getting active context:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const putActiveContext = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const { workspaceId, groupId } = req.body;

        // Validate that the group still exists before saving (prevents FK violation
        // when the user navigates to a group that was just deleted)
        let safeGroupId: string | null = groupId ?? null;
        if (safeGroupId) {
            const [grp] = await db.select({ id: groups.id }).from(groups).where(eq(groups.id, safeGroupId));
            if (!grp) safeGroupId = null;
        }

        await db.insert(userActiveContext).values({
            user_id: userId,
            workspace_id: workspaceId ?? null,
            group_id: safeGroupId,
            updated_at: new Date(),
        }).onConflictDoUpdate({
            target: userActiveContext.user_id,
            set: {
                workspace_id: workspaceId ?? null,
                group_id: safeGroupId,
                updated_at: new Date(),
            },
        });

        res.json({
            workspaceId: workspaceId ?? null,
            groupId: safeGroupId,
        });
    } catch (error) {
        console.error('Error saving active context:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};
