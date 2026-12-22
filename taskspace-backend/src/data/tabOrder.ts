import { eq, max } from 'drizzle-orm';
import type { db } from './drizzle';
import { tabs } from './schema';

type Database = Pick<typeof db, 'select'>;

/** Position that puts a tab at the end of its group. */
export async function nextTabOrder(database: Database, groupId: string): Promise<number> {
    const [row] = await database.select({ last: max(tabs.order_index) }).from(tabs).where(eq(tabs.group_id, groupId));
    return (row?.last ?? -1) + 1;
}
