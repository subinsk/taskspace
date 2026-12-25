import { createHash, randomBytes } from 'crypto';
import { Response } from 'express';
import { and, asc, eq, gt, inArray, lte } from 'drizzle-orm';
import { config } from '../../config';
import { findSpace } from '../../data/access';
import { sharesSpaces } from '../../data/changes';
import { db } from '../../data/drizzle';
import { groups, tabs, tabSessions, userActiveContext, users, workspaceInvites, workspaceMembers, workspaces } from '../../data/schema';
import { mailer } from '../../services/mail';
import { HttpError } from '../errors';
import type { AuthRequest } from '../middleware/auth';
import { param, requireEmail, requireOwnSpace, requireSpace } from '../params';

const INVITE_DAYS = 14;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const person = { id: users.id, name: users.name, email: users.email };

export const getMembers = async (req: AuthRequest, res: Response) => {
    const space = await requireSpace(req);
    const owned = space.user_id === req.user!.id;
    const [[owner], members, invites] = await Promise.all([
        db.select(person).from(users).where(eq(users.id, space.user_id)),
        db.select(person).from(workspaceMembers).innerJoin(users, eq(workspaceMembers.user_id, users.id))
            .where(eq(workspaceMembers.workspace_id, space.id)).orderBy(asc(workspaceMembers.created_at)),
        owned
            ? db.select({ id: workspaceInvites.id, email: workspaceInvites.email, expires_at: workspaceInvites.expires_at })
                .from(workspaceInvites)
                .where(and(eq(workspaceInvites.workspace_id, space.id), gt(workspaceInvites.expires_at, new Date())))
                .orderBy(asc(workspaceInvites.expires_at))
            : [],
    ]);
    res.json({ members: [{ ...owner, owner: true }, ...members.map((m) => ({ ...m, owner: false }))], invites });
};

export const createInvite = async (req: AuthRequest, res: Response) => {
    const space = await requireOwnSpace(req);
    const email = requireEmail(req.body?.email);

    await db.delete(workspaceInvites).where(and(eq(workspaceInvites.workspace_id, space.id), lte(workspaceInvites.expires_at, new Date())));
    const token = randomBytes(24).toString('base64url');
    const [invite] = await db.insert(workspaceInvites).values({
        workspace_id: space.id,
        email,
        token_hash: hash(token),
        expires_at: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
    }).returning();
    const link = `${config.websiteUrl}/app/invite/${token}`;

    const [inviter] = await db.select().from(users).where(eq(users.id, req.user!.id));
    let emailed = false;
    // Only confirmed people can make us email strangers. Everyone else can still pass the link on themselves.
    if (mailer.available && inviter.email_verified_at) {
        try {
            await mailer.send(email, `${inviter.name ?? inviter.email} shared a TaskSpace space with you`, [
                `${inviter.name ?? inviter.email} (${inviter.email}) invited you to the space "${space.title}".`,
                `Join it here:\n\n${link}`,
                `The link works once, for ${INVITE_DAYS} days. If you do not know this person, ignore this email.`,
            ].join('\n\n'));
            emailed = true;
        } catch (err) {
            console.error('Invitation email failed:', (err as Error).message);
        }
    }
    res.status(201).json({ id: invite.id, link, emailed });
};

export const deleteInvite = async (req: AuthRequest, res: Response) => {
    const space = await requireOwnSpace(req);
    const [gone] = await db.delete(workspaceInvites)
        .where(and(eq(workspaceInvites.id, param(req, 'inviteId')), eq(workspaceInvites.workspace_id, space.id)))
        .returning({ id: workspaceInvites.id });
    if (!gone) throw new HttpError(404, 'Invitation not found');
    res.status(204).send();
};

export const removeMember = async (req: AuthRequest, res: Response) => {
    const space = await requireSpace(req);
    const memberId = param(req, 'userId');
    if (memberId !== req.user!.id && space.user_id !== req.user!.id) {
        throw new HttpError(403, 'Only the owner of this space can remove people');
    }
    if (memberId === space.user_id) throw new HttpError(400, 'The owner cannot leave their own space');

    await db.transaction(async (tx) => {
        const [gone] = await tx.delete(workspaceMembers)
            .where(and(eq(workspaceMembers.workspace_id, space.id), eq(workspaceMembers.user_id, memberId)))
            .returning({ id: workspaceMembers.user_id });
        if (!gone) throw new HttpError(404, 'This person is not in the space');
        const here = tx.select({ id: groups.id }).from(groups).where(eq(groups.workspace_id, space.id));
        await tx.delete(tabs).where(and(eq(tabs.user_id, memberId), inArray(tabs.group_id, here)));
        await tx.delete(tabSessions).where(and(eq(tabSessions.user_id, memberId), inArray(tabSessions.group_id, here)));
        await tx.delete(userActiveContext).where(and(eq(userActiveContext.user_id, memberId), eq(userActiveContext.workspace_id, space.id)));
    });
    res.status(204).send();
};

const validInvite = (token: string) => and(eq(workspaceInvites.token_hash, hash(token)), gt(workspaceInvites.expires_at, new Date()));

async function requireInvite(req: AuthRequest) {
    const [found] = await db.select({ workspaceId: workspaces.id, title: workspaces.title, ownerId: users.id, ownerName: users.name, ownerEmail: users.email })
        .from(workspaceInvites)
        .innerJoin(workspaces, eq(workspaceInvites.workspace_id, workspaces.id))
        .innerJoin(users, eq(workspaces.user_id, users.id))
        .where(validInvite(param(req, 'token')));
    if (!found) throw new HttpError(404, 'This invitation is no longer valid');
    return found;
}

export const getInvite = async (req: AuthRequest, res: Response) => {
    const { title, ownerName, ownerEmail } = await requireInvite(req);
    res.json({ workspaceTitle: title, invitedBy: ownerName ?? ownerEmail });
};

export const acceptInvite = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const { workspaceId, ownerId } = await requireInvite(req);
    if (!(await findSpace(db, workspaceId, userId))) {
        await db.transaction(async (tx) => {
            // Deleting it is what makes it work once: of two people at the same moment, only one gets a row back
            const [used] = await tx.delete(workspaceInvites).where(validInvite(param(req, 'token'))).returning({ id: workspaceInvites.id });
            if (!used) throw new HttpError(404, 'This invitation is no longer valid');
            await tx.insert(workspaceMembers).values({ workspace_id: workspaceId, user_id: userId }).onConflictDoNothing();
        });
    }
    sharesSpaces(ownerId);
    sharesSpaces(userId);
    res.json({ workspaceId });
};
