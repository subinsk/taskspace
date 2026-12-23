import { Response } from 'express';
import { and, asc, desc, eq, ilike, or } from 'drizzle-orm';
import { canOpen } from '../../data/access';
import { db } from '../../data/drizzle';
import { groups, savedLinks, tabs, workspaces } from '../../data/schema';
import type { AuthRequest } from '../middleware/auth';

const MAX_QUERY = 200;

export const search = async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const text = typeof req.query.q === 'string' ? req.query.q.replaceAll('\0', '').trim().slice(0, MAX_QUERY) : '';
    if (!text) return void res.json({ spaces: [], groups: [], tabs: [], links: [] });

    const pattern = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    const inSpace = { workspace_id: workspaces.id, workspace_title: workspaces.title };
    const [spaces, foundGroups, foundTabs, links] = await Promise.all([
        db.select({ id: workspaces.id, title: workspaces.title }).from(workspaces)
            .where(and(canOpen(userId), ilike(workspaces.title, pattern))).orderBy(asc(workspaces.title)).limit(5),
        db.select({ id: groups.id, title: groups.title, ...inSpace }).from(groups)
            .innerJoin(workspaces, eq(groups.workspace_id, workspaces.id))
            .where(and(canOpen(userId), ilike(groups.title, pattern))).orderBy(asc(groups.title)).limit(5),
        db.select({
            id: tabs.id, title: tabs.title, url: tabs.url, favicon: tabs.favicon, group_id: groups.id, group_title: groups.title, ...inSpace,
        }).from(tabs)
            .innerJoin(groups, eq(tabs.group_id, groups.id)).innerJoin(workspaces, eq(groups.workspace_id, workspaces.id))
            .where(and(eq(tabs.user_id, userId), canOpen(userId), or(ilike(tabs.title, pattern), ilike(tabs.url, pattern))))
            .orderBy(desc(tabs.updated_at)).limit(20),
        db.select({ id: savedLinks.id, title: savedLinks.title, url: savedLinks.url, favicon: savedLinks.favicon, ...inSpace }).from(savedLinks)
            .innerJoin(workspaces, eq(savedLinks.workspace_id, workspaces.id))
            .where(and(canOpen(userId), or(ilike(savedLinks.title, pattern), ilike(savedLinks.url, pattern))))
            .orderBy(desc(savedLinks.created_at)).limit(10),
    ]);
    res.json({ spaces, groups: foundGroups, tabs: foundTabs, links });
};
