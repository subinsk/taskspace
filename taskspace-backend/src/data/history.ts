import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { db } from './drizzle';
import { tabs, tabSessions, type SessionTab } from './schema';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Tab = typeof tabs.$inferSelect;

const SESSION_MS = 60 * 60 * 1000;
const KEEP = 30;

const isPage = (tab: { url: string }) => /^https?:/i.test(tab.url);
const remembered = ({ id, title, url, favicon }: Tab): SessionTab => ({ id, title, url, favicon });

/**
 * Call before deleting a tab. The first removal records everything open in the group; for an hour after that,
 * removed tabs that are not in the record yet are added to it. So every closed tab can be brought back, without
 * keeping a copy of the group for each one.
 */
export async function rememberTab(tx: Tx, tab: Tab): Promise<void> {
    if (!isPage(tab)) return;
    // The app and the extension can remove the same tab at the same moment
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${tab.group_id + tab.user_id}))`);

    const mine = and(eq(tabSessions.group_id, tab.group_id), eq(tabSessions.user_id, tab.user_id));
    const [last] = await tx.select().from(tabSessions).where(mine).orderBy(desc(tabSessions.started_at)).limit(1);
    if (last && Date.now() - last.started_at.getTime() < SESSION_MS) {
        const known = last.tabs.find((t) => t.id === tab.id);
        if (known?.url === tab.url) return;
        const list = known ? last.tabs.map((t) => (t === known ? remembered(tab) : t)) : [...last.tabs, remembered(tab)];
        await tx.update(tabSessions).set({ tabs: list }).where(eq(tabSessions.id, last.id));
        return;
    }

    const open = await tx.select().from(tabs)
        .where(and(eq(tabs.group_id, tab.group_id), eq(tabs.user_id, tab.user_id)))
        .orderBy(asc(tabs.order_index), asc(tabs.id));
    if (!open.some((t) => t.id === tab.id)) return; // the other one got here first
    await tx.insert(tabSessions).values({
        group_id: tab.group_id, user_id: tab.user_id, tabs: open.filter(isPage).map(remembered), started_at: new Date(),
    });
    await tx.delete(tabSessions).where(inArray(tabSessions.id,
        tx.select({ id: tabSessions.id }).from(tabSessions).where(mine).orderBy(desc(tabSessions.started_at)).offset(KEEP)));
}
