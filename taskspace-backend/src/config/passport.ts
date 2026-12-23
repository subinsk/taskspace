import '../config'; // Ensure config (and env) loaded before reading env
import passport from 'passport';
import { Strategy as GoogleStrategy, type Profile } from 'passport-google-oauth20';
import { db } from '../data/drizzle';
import { users } from '../data/schema';
import { eq } from 'drizzle-orm';
import { config } from './index';
import { findByEmail } from '../services/accounts';

type Result = { user: typeof users.$inferSelect } | { refused: string };

/** Find or create the account for a Google sign-in. */
export async function googleAccount(profile: Pick<Profile, 'id' | 'displayName' | 'emails' | 'photos'>): Promise<Result> {
    const [known] = await db.select().from(users).where(eq(users.google_id, profile.id)).limit(1);
    if (known) return { user: known };

    const { value: email, verified } = profile.emails?.[0] ?? {};
    const email_verified_at = verified ? new Date() : null;
    const details = { google_id: profile.id, name: profile.displayName, avatar_url: profile.photos?.[0]?.value };
    if (email) {
        const sameEmail = await findByEmail(email);
        // Joining the accounts lets each sign-in open the other's data, so both must have proved the address is theirs.
        if (sameEmail?.password_hash && !sameEmail.email_verified_at) {
            return { refused: 'This email already has a password. Please sign in with it.' };
        }
        if (sameEmail && !verified) return { refused: 'Please confirm this email address with Google first.' };
        if (sameEmail) {
            const [linked] = await db.update(users)
                .set({ ...details, email_verified_at: sameEmail.email_verified_at ?? email_verified_at })
                .where(eq(users.id, sameEmail.id)).returning();
            return { user: linked };
        }
    }
    const [created] = await db.insert(users)
        .values({ ...details, email_verified_at, email: email || `no-email-${profile.id}@no-email.invalid` }).returning();
    return { user: created };
}

// Google Strategy
if (config.googleClientId && config.googleClientSecret) {
    passport.use(new GoogleStrategy({
        clientID: config.googleClientId,
        clientSecret: config.googleClientSecret,
        callbackURL: "/api/v1/auth/google/callback"
    }, async (_accessToken, _refreshToken, profile, done) => {
        try {
            const result = await googleAccount(profile);
            if ('refused' in result) return done(null, false, { message: result.refused });
            return done(null, result.user);
        } catch (err) {
            return done(err, undefined);
        }
    }));
}
