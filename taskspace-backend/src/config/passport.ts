import '../config'; // Ensure config (and env) loaded before reading env
import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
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

// Google Strategy
if (config.googleClientId && config.googleClientSecret) {
    passport.use(new GoogleStrategy({
        clientID: config.googleClientId,
        clientSecret: config.googleClientSecret,
        callbackURL: "/api/v1/auth/google/callback"
    }, async (_accessToken, _refreshToken, profile, done) => {
        try {
            // Check if user exists by Google ID
            const existingUser = await db.select().from(users).where(eq(users.google_id, profile.id)).limit(1);

            if (existingUser[0]) {
                return done(null, existingUser[0]);
            }

            // Check if user exists by Email (link account)
            const email = profile.emails?.[0].value;
            if (email) {
                const existingEmailUser = await db.select().from(users).where(eq(users.email, email)).limit(1);
                if (existingEmailUser[0]) {
                    // Update with Google ID
                    await db.update(users).set({
                        google_id: profile.id,
                        avatar_url: profile.photos?.[0].value,
                        name: profile.displayName
                    }).where(eq(users.id, existingEmailUser[0].id));

                    return done(null, { ...existingEmailUser[0], google_id: profile.id });
                }
            }

            // Create new user
            const newUser = await db.insert(users).values({
                google_id: profile.id,
                email: email || `no-email-${profile.id}@taskspace.app`, // Fallback
                name: profile.displayName,
                avatar_url: profile.photos?.[0].value
            }).returning();

            return done(null, newUser[0]);

        } catch (err) {
            return done(err, undefined);
        }
    }));
}
