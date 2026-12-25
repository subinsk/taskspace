import { eq, exists, or } from 'drizzle-orm';
import { sharesSpaces, TRUST_MS } from './changes';
import { db } from './drizzle';
import { users, workspaceMembers, workspaces } from './schema';

/** Every request asks this, so the answer is kept in memory. The same question finds out who shares spaces. */
const known = new Map<string, { until: number; user: Promise<{ validFrom: Date | null } | undefined> }>();

/** From when this person's sign-ins count, or undefined if there is no such person. */
export async function sessionsOf(userId: string) {
    const kept = known.get(userId);
    if (kept && kept.until > Date.now()) return kept.user;

    const shared = db.select({ id: workspaces.id }).from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspace_id, workspaces.id))
        .where(or(eq(workspaceMembers.user_id, userId), eq(workspaces.user_id, userId)));
    const user = db.select({ validFrom: users.sessions_valid_from, shares: exists(shared).mapWith(Boolean) }).from(users)
        .where(eq(users.id, userId)).then(([row]) => {
            if (row?.shares) sharesSpaces(userId);
            return row;
        });
    // Kept before the answer is in: if the password is reset meanwhile, forgetSessions() removes this older answer too
    const entry = { until: Date.now() + TRUST_MS, user };
    known.set(userId, entry);
    const drop = () => { if (known.get(userId) === entry) known.delete(userId); };
    user.then((row) => { if (!row) drop(); }, drop);
    return user;
}

/** Call after changing sessions_valid_from. */
export function forgetSessions(userId: string): void {
    known.delete(userId);
}
