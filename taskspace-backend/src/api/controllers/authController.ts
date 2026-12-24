import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import passport from 'passport';
import { config } from '../../config';
import { issueAuthCode, consumeAuthCode } from '../../config/authCodes';
import { db } from '../../data/drizzle';
import { users } from '../../data/schema';
import { confirmEmail, findByEmail, resetPassword, sendPasswordReset, sendVerification, signIn } from '../../services/accounts';
import { mailer } from '../../services/mail';
import { HttpError } from '../errors';
import { oneLine, requireEmail } from '../params';

const MIN_PASSWORD = 8;

function requirePassword(value: unknown): string {
    if (typeof value !== 'string' || value.length < MIN_PASSWORD) {
        throw new HttpError(400, `The password needs at least ${MIN_PASSWORD} characters`);
    }
    return value;
}

export const authController = {
    async register(req: Request, res: Response) {
        if (!config.passwordSignUp) throw new HttpError(403, 'Please sign up with Google');
        const { email: givenEmail, password: givenPassword, name } = req.body ?? {};
        if (!givenEmail || !givenPassword) throw new HttpError(400, 'Email and password required');
        const email = requireEmail(givenEmail);
        const password = requirePassword(givenPassword);
        if (await findByEmail(email)) throw new HttpError(400, 'User already exists');

        const [user] = await db.insert(users).values({
            email,
            name: oneLine(name).slice(0, 255) || email.split('@')[0],
            password_hash: await bcrypt.hash(password, 10),
        }).onConflictDoNothing().returning();
        if (!user) throw new HttpError(400, 'User already exists'); // signed up twice at the same moment

        // The account works without it, so do not make them wait
        if (mailer.available) sendVerification(user).catch((err) => console.error('Verification email failed:', err.message));
        res.status(201).json(signIn(user));
    },

    async login(req: Request, res: Response) {
        const { email, password } = req.body ?? {};
        if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
            throw new HttpError(400, 'Email and password required');
        }
        const user = await findByEmail(email);
        if (!user) throw new HttpError(401, 'Invalid credentials');
        if (!user.password_hash) throw new HttpError(401, 'Please use Google login for this account');
        if (!(await bcrypt.compare(password, user.password_hash))) throw new HttpError(401, 'Invalid credentials');
        res.json(signIn(user));
    },

    async forgotPassword(req: Request, res: Response) {
        if (!mailer.available) throw new HttpError(503, 'Email is not set up on this server, so the password cannot be reset');
        const email = requireEmail(req.body?.email);
        // Same answer, just as fast, whether or not the account exists: this must not reveal who has one
        findByEmail(email)
            .then((user) => user && sendPasswordReset(user))
            .catch((err) => console.error('Password reset email failed:', err.message));
        res.json({ ok: true });
    },

    async resetPassword(req: Request, res: Response) {
        const password = requirePassword(req.body?.password);
        const user = await resetPassword(req.body?.token, () => bcrypt.hash(password, 10));
        if (!user) throw new HttpError(400, 'This link has expired or was already used. Please ask for a new one.');
        res.json(signIn(user));
    },

    async verifyEmail(req: Request, res: Response) {
        if (!(await confirmEmail(req.body?.token))) throw new HttpError(400, 'This link is not valid or has expired');
        res.json({ ok: true });
    },

    googleAuth(req: Request, res: Response, next: NextFunction) {
        // The website makes up `state` and checks it on return, so nobody can be signed in through someone else's link
        const state = typeof req.query.state === 'string' ? req.query.state : undefined;
        passport.authenticate('google', {
            scope: ['profile', 'email'],
            state,
            session: false
        })(req, res, next);
    },

    googleCallback(req: Request, res: Response, next: NextFunction) {
        const websiteUrl = config.websiteUrl;
        const loginUrl = `${websiteUrl}/login`;
        passport.authenticate('google', { session: false }, (err: any, user: any, info?: { message?: string }) => {
            if (err) {
                console.error('Google auth error:', err);
                return res.redirect(loginUrl + '?error=' + encodeURIComponent('Authentication failed'));
            }

            if (!user) {
                return res.redirect(loginUrl + '?error=' + encodeURIComponent(info?.message ?? 'No user found'));
            }

            try {
                const { token, user: userData } = signIn(user);

                // One-time code flow: no token in URL (secure)
                const code = issueAuthCode(token, userData);
                const state = typeof req.query.state === 'string' ? req.query.state : '';
                res.redirect(`${websiteUrl}/auth/callback?code=${code}&state=${encodeURIComponent(state)}`);
            } catch (error) {
                console.error('Token generation error:', error);
                res.redirect(loginUrl + '?error=' + encodeURIComponent('Token generation failed'));
            }
        })(req, res, next);
    },

    /** Exchange one-time code for token + user (no token in URL). */
    async exchange(req: Request, res: Response) {
        const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
        if (!code) {
            return res.status(400).json({ error: 'Missing code' });
        }
        const data = consumeAuthCode(code);
        if (!data) {
            return res.status(400).json({ error: 'Invalid or expired code' });
        }
        res.json({ token: data.token, user: data.user });
    }
};

