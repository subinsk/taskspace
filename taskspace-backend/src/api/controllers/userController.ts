import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { changed } from '../../data/changes';
import { db } from '../../data/drizzle';
import { workspaces, groups, userActiveContext, users } from '../../data/schema';
import { eq, and, sql } from 'drizzle-orm';
import { findGroup, findSpace } from '../../data/access';
import { sendVerification } from '../../services/accounts';
import { mailer } from '../../services/mail';
import { HttpError } from '../errors';
import { UNSAVED } from '../params';

const UNTITLED_GROUP_TITLE = 'Untitled';

export const getUngroupedContext = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;

        let made = false;
        const { workspace, group } = await db.transaction(async (tx) => {
            // Two open TaskSpace pages ask at the same moment; without this each would create its own Unsaved space
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${userId}))`);

            let [workspace] = await tx.select().from(workspaces).where(
                and(eq(workspaces.user_id, userId), eq(workspaces.title, UNSAVED))
            );

            if (!workspace) {
                made = true;
                [workspace] = await tx.insert(workspaces).values({
                    user_id: userId,
                    title: UNSAVED,
                    order_index: -1,
                }).returning();
            }

            // Unsaved workspace has groups named "Untitled" (can have multiple)
            let [group] = await tx.select().from(groups).where(
                and(eq(groups.workspace_id, workspace.id), eq(groups.title, UNTITLED_GROUP_TITLE))
            );

            if (!group) {
                made = true;
                [group] = await tx.insert(groups).values({
                    workspace_id: workspace.id,
                    title: UNTITLED_GROUP_TITLE,
                    order_index: 0,
                }).returning();
            }

            return { workspace, group };
        });
        if (made) changed('spaces', userId); // only writes are counted by themselves

        res.json({
            workspaceId: workspace.id,
            groupId: group.id,
        });
    } catch (error) {
        console.error('Error getting ungrouped context:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

/** The given space and group, leaving out what is gone or no longer shared with the user. */
async function openable(userId: string, workspaceId: string | null, groupId: string | null) {
    const space = workspaceId ? await findSpace(db, workspaceId, userId) : undefined;
    const found = space && groupId ? await findGroup(db, groupId, userId) : undefined;
    return { workspaceId: space?.id ?? null, groupId: found?.space.id === space?.id ? found?.group.id ?? null : null };
}

export const getActiveContext = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const [row] = await db.select().from(userActiveContext).where(eq(userActiveContext.user_id, userId));
    res.json(await openable(userId, row?.workspace_id ?? null, row?.group_id ?? null));
};

export const putActiveContext = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const context = await openable(userId, req.body?.workspaceId ?? null, req.body?.groupId ?? null);
    const values = { workspace_id: context.workspaceId, group_id: context.groupId, updated_at: new Date() };
    await db.insert(userActiveContext).values({ user_id: userId, ...values })
        .onConflictDoUpdate({ target: userActiveContext.user_id, set: values });
    res.json(context);
};

async function currentUser(req: AuthRequest) {
    const [user] = await db.select().from(users).where(eq(users.id, req.user!.id));
    return user;
}

export const getMe = async (req: AuthRequest, res: Response) => {
    const user = await currentUser(req);
    res.json({
        id: user.id,
        email: user.email,
        name: user.name,
        avatar_url: user.avatar_url,
        emailVerified: user.email_verified_at !== null,
        canSendEmail: mailer.available,
    });
};

export const resendVerification = async (req: AuthRequest, res: Response) => {
    if (!mailer.available) throw new HttpError(503, 'Email is not set up on this server');
    const user = await currentUser(req);
    if (!user.email_verified_at) await sendVerification(user);
    res.json({ ok: true });
};
