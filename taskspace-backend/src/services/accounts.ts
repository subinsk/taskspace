import jwt from 'jsonwebtoken';
import { desc, eq, sql } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../data/drizzle';
import { users } from '../data/schema';
import { forgetSessions } from '../data/sessions';
import { mailer } from './mail';

export type User = typeof users.$inferSelect;

/** Email addresses are compared without case. An exact match wins, as older accounts may differ only in case. */
export async function findByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${email.trim()})`)
        .orderBy(desc(eq(users.email, email.trim()))).limit(1);
    return user;
}

export function signIn(user: User) {
    return {
        user: { id: user.id, email: user.email, name: user.name, avatar_url: user.avatar_url },
        token: jwt.sign({ id: user.id }, config.jwtSecret, { expiresIn: '7d' }),
    };
}

// Emailed links are signed with their own keys, so they can never be used as a sign-in or for the other purpose.
const verifyKey = () => `${config.jwtSecret}:verify`;
/** Includes the current password, so a link stops working once it has been used. */
const resetKey = (user: User) => `${config.jwtSecret}:reset:${user.password_hash ?? ''}`;

const link = (page: string, token: string) => `${config.websiteUrl}/${page}?token=${token}`;

export async function sendVerification(user: User): Promise<void> {
    const token = jwt.sign({ id: user.id }, verifyKey(), { expiresIn: '7d' });
    await mailer.send(user.email, 'Confirm your email for TaskSpace', [
        'Please confirm that this is your email address:',
        link('verify-email', token),
        'The link works for 7 days. If you did not create a TaskSpace account, do not open it.',
    ].join('\n\n'));
}

export async function sendPasswordReset(user: User): Promise<void> {
    const token = jwt.sign({ id: user.id }, resetKey(user), { expiresIn: '1h' });
    await mailer.send(user.email, 'Reset your TaskSpace password', [
        'Choose a new password here:',
        link('reset-password', token),
        'The link works once, for 1 hour. If you did not ask for this, ignore this email and your password stays the same.',
    ].join('\n\n'));
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function userFromLink(token: unknown, key: (user: User) => string): Promise<User | null> {
    if (typeof token !== 'string') return null;
    const claimed = jwt.decode(token);
    if (!claimed || typeof claimed === 'string' || !UUID.test(claimed.id)) return null;
    const [user] = await db.select().from(users).where(eq(users.id, claimed.id));
    if (!user) return null;
    try {
        jwt.verify(token, key(user));
        return user;
    } catch {
        return null;
    }
}

export async function confirmEmail(token: unknown): Promise<boolean> {
    const user = await userFromLink(token, verifyKey);
    if (!user) return false;
    if (!user.email_verified_at) await db.update(users).set({ email_verified_at: new Date() }).where(eq(users.id, user.id));
    return true;
}

/** Set a new password and sign out everywhere else. Opening the link also proves the address is theirs. */
export async function resetPassword(token: unknown, hash: () => Promise<string>): Promise<User | null> {
    const user = await userFromLink(token, resetKey);
    if (!user) return null;
    const now = new Date();
    const [updated] = await db.update(users).set({
        password_hash: await hash(),
        email_verified_at: user.email_verified_at ?? now,
        sessions_valid_from: new Date(Math.floor(now.getTime() / 1000) * 1000), // tokens only record whole seconds
    }).where(eq(users.id, user.id)).returning();
    forgetSessions(user.id);
    return updated;
}
