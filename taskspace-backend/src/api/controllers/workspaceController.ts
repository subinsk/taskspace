import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { db } from '../../data/drizzle';
import { workspaces } from '../../data/schema';
import { eq, asc } from 'drizzle-orm';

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

        const result = await db.insert(workspaces).values({
            user_id: userId,
            title,
            order_index: order_index || 0
        }).returning();

        res.status(201).json(result[0]);
    } catch (error) {
        console.error('Error creating workspace:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
}
