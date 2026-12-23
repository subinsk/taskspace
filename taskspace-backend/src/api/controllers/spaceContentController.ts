import { Response } from 'express';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../data/drizzle';
import { savedLinks, tabs, tabSessions, workspaceNotes } from '../../data/schema';
import { nextTabOrder } from '../../data/tabOrder';
import { HttpError } from '../errors';
import type { AuthRequest } from '../middleware/auth';
import { oneLine, param, requireGroup, requireSpace, requireTitle } from '../params';

const MAX_LINKS_PER_CALL = 200;
const MAX_URL = 8192;
const MAX_NOTES = 50_000;

const linkColumns = {
    id: savedLinks.id, title: savedLinks.title, url: savedLinks.url, favicon: savedLinks.favicon, created_at: savedLinks.created_at,
};

// ─── Saved links ─────────────────────────────────────────────────────────────

/** Only web pages: other people in the space click these, so a javascript: address must never get in. */
function requireLink(value: unknown) {
    const { title, url, favicon } = (value ?? {}) as Record<string, unknown>;
    if (typeof url !== 'string' || url.length > MAX_URL || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
        throw new HttpError(400, 'Links must start with http:// or https://');
    }
    return {
        url: url.replaceAll('\0', ''),
        title: oneLine(title).slice(0, 500) || url,
        favicon: typeof favicon === 'string' && favicon.length <= MAX_URL && /^(https?:|data:image\/)/i.test(favicon) ? favicon : null,
    };
}

export const getLinks = async (req: AuthRequest, res: Response) => {
    const space = await requireSpace(req);
    res.json(await db.select(linkColumns).from(savedLinks)
        .where(eq(savedLinks.workspace_id, space.id)).orderBy(asc(savedLinks.created_at), asc(savedLinks.id)));
};

export const addLinks = async (req: AuthRequest, res: Response) => {
    const space = await requireSpace(req);
    const given: unknown = req.body?.links;
    if (!Array.isArray(given) || given.length === 0) throw new HttpError(400, 'links must be a list');
    if (given.length > MAX_LINKS_PER_CALL) throw new HttpError(400, `At most ${MAX_LINKS_PER_CALL} links at a time`);

    const byUrl = new Map(given.map(requireLink).reverse().map((link) => [link.url, link])); // the first of each address wins
    const existing = await db.select({ url: savedLinks.url }).from(savedLinks)
        .where(and(eq(savedLinks.workspace_id, space.id), inArray(savedLinks.url, [...byUrl.keys()])));
    for (const { url } of existing) byUrl.delete(url);

    // A millisecond apart, so they keep the order they were given in
    const now = Date.now();
    const links = [...byUrl.values()].reverse()
        .map((link, i) => ({ ...link, workspace_id: space.id, created_at: new Date(now + i) }));
    res.status(201).json(links.length > 0 ? await db.insert(savedLinks).values(links).returning(linkColumns) : []);
};

const thisLink = async (req: AuthRequest) => {
    const space = await requireSpace(req);
    return and(eq(savedLinks.id, param(req, 'linkId')), eq(savedLinks.workspace_id, space.id));
};

export const renameLink = async (req: AuthRequest, res: Response) => {
    const where = await thisLink(req);
    const [link] = await db.update(savedLinks).set({ title: requireTitle(req.body?.title) }).where(where).returning(linkColumns);
    if (!link) throw new HttpError(404, 'Link not found');
    res.json(link);
};

export const deleteLink = async (req: AuthRequest, res: Response) => {
    const [gone] = await db.delete(savedLinks).where(await thisLink(req)).returning({ id: savedLinks.id });
    if (!gone) throw new HttpError(404, 'Link not found');
    res.status(204).send();
};

// ─── Notes ───────────────────────────────────────────────────────────────────

const noteColumns = { text: workspaceNotes.text, version: workspaceNotes.version };

async function readNotes(spaceId: string) {
    const [notes] = await db.select(noteColumns).from(workspaceNotes).where(eq(workspaceNotes.workspace_id, spaceId));
    return notes ?? { text: '', version: 0 };
}

export const getNotes = async (req: AuthRequest, res: Response) => {
    res.json(await readNotes((await requireSpace(req)).id));
};

export const putNotes = async (req: AuthRequest, res: Response) => {
    const space = await requireSpace(req);
    const { text, version } = req.body ?? {};
    if (typeof text !== 'string' || !Number.isInteger(version)) throw new HttpError(400, 'text and version are required');
    if (text.length > MAX_NOTES) throw new HttpError(400, `Notes can have at most ${MAX_NOTES} characters`);

    const next = { text: text.replaceAll('\0', ''), version: version + 1 };
    // Only succeeds if nobody saved since this version was read
    const [saved] = version === 0
        ? await db.insert(workspaceNotes).values({ workspace_id: space.id, ...next }).onConflictDoNothing().returning(noteColumns)
        : await db.update(workspaceNotes).set(next)
            .where(and(eq(workspaceNotes.workspace_id, space.id), eq(workspaceNotes.version, version))).returning(noteColumns);
    if (!saved) throw new HttpError(409, 'Someone else changed these notes', { current: await readNotes(space.id) });
    res.json(saved);
};

// ─── Tab history ─────────────────────────────────────────────────────────────

const mySessions = (groupId: string, userId: string) => and(eq(tabSessions.group_id, groupId), eq(tabSessions.user_id, userId));

export const getSessions = async (req: AuthRequest, res: Response) => {
    const { group } = await requireGroup(req);
    res.json(await db.select({ id: tabSessions.id, started_at: tabSessions.started_at, tabs: tabSessions.tabs }).from(tabSessions)
        .where(mySessions(group.id, req.user!.id)).orderBy(desc(tabSessions.started_at)));
};

export const restoreSession = async (req: AuthRequest, res: Response) => {
    const { group } = await requireGroup(req);
    const userId = req.user!.id;
    const [session] = await db.select().from(tabSessions)
        .where(and(eq(tabSessions.id, param(req, 'sessionId')), mySessions(group.id, userId)));
    if (!session) throw new HttpError(404, 'That earlier version is no longer available');

    const restored = await db.transaction(async (tx) => {
        const open = await tx.select({ url: tabs.url }).from(tabs).where(and(eq(tabs.group_id, group.id), eq(tabs.user_id, userId)));
        const present = new Set(open.map((t) => t.url));
        const missing = session.tabs.filter((t) => !present.has(t.url) && present.add(t.url));
        if (missing.length === 0) return 0;
        const first = await nextTabOrder(tx, group.id);
        await tx.insert(tabs).values(missing.map(({ title, url, favicon }, i) => ({
            group_id: group.id, user_id: userId, title, url, favicon, order_index: first + i,
        })));
        return missing.length;
    });
    res.json({ restored });
};
