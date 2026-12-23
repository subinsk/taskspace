import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from './drizzle';
import { groups, workspaceMembers, workspaces } from './schema';

type Database = Pick<typeof db, 'select'>;

/** Condition for spaces the user owns or that are shared with them. */
export function canOpen(userId: string) {
    const shared = db.select({ id: workspaceMembers.workspace_id }).from(workspaceMembers).where(eq(workspaceMembers.user_id, userId));
    return or(eq(workspaces.user_id, userId), inArray(workspaces.id, shared));
}

export async function findSpace(database: Database, spaceId: string, userId: string) {
    const [space] = await database.select().from(workspaces).where(and(eq(workspaces.id, spaceId), canOpen(userId)));
    return space as typeof space | undefined;
}

/** A group the user can open, together with its space. */
export async function findGroup(database: Database, groupId: string, userId: string) {
    const [found] = await database.select({ group: groups, space: workspaces }).from(groups)
        .innerJoin(workspaces, eq(groups.workspace_id, workspaces.id))
        .where(and(eq(groups.id, groupId), canOpen(userId)));
    return found as typeof found | undefined;
}
