import '../config'; // Ensure config (and env) loaded before reading env
import passport from 'passport';
import { Strategy as GoogleStrategy, type Profile } from 'passport-google-oauth20';
import { Strategy as LocalStrategy } from 'passport-local';
import bcrypt from 'bcryptjs';
import { db } from '../data/drizzle';
import { users } from '../data/schema';
import { eq } from 'drizzle-orm';
import { config } from './index';

// Local Strategy
passport.use(new LocalStrategy({
    usernameField: 'email',
    passwordField: 'password'
}, async (email, password, done) => {
    try {
        const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
        const user = result[0];

        if (!user) {
            return done(null, false, { message: 'Incorrect email.' });
        }

        if (!user.password_hash) {
            return done(null, false, { message: 'Use Google Login' });
        }

        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return done(null, false, { message: 'Incorrect password.' });
        }

        return done(null, user);
    } catch (err) {
        return done(err);
    }
}));

type Result = { user: typeof users.$inferSelect } | { refused: string };

/** Find or create the account for a Google sign-in. */
export async function googleAccount(profile: Pick<Profile, 'id' | 'displayName' | 'emails' | 'photos'>): Promise<Result> {
    const [known] = await db.select().from(users).where(eq(users.google_id, profile.id)).limit(1);
    if (known) return { user: known };

    const email = profile.emails?.[0]?.value;
    const details = { google_id: profile.id, name: profile.displayName, avatar_url: profile.photos?.[0]?.value };
    if (email) {
        const [sameEmail] = await db.select().from(users).where(eq(users.email, email)).limit(1);
        // Sign-up does not verify emails, so whoever set this password may not own the address.
        // Joining the accounts would let them into the Google user's data.
        if (sameEmail?.password_hash) return { refused: 'This email already has a password. Please sign in with it.' };
        if (sameEmail) {
            const [linked] = await db.update(users).set(details).where(eq(users.id, sameEmail.id)).returning();
            return { user: linked };
        }
    }
    const [created] = await db.insert(users)
        .values({ ...details, email: email || `no-email-${profile.id}@taskspace.app` }).returning();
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
