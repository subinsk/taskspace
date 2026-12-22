import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import passport from 'passport';
import { config } from '../../config';
import { issueAuthCode, consumeAuthCode } from '../../config/authCodes';
import { db } from '../../data/drizzle';
import { users } from '../../data/schema';
import { eq } from 'drizzle-orm';

export const authController = {
    async register(req: Request, res: Response) {
        try {
            const { email, password, name } = req.body;

            if (!email || !password) {
                return res.status(400).json({ error: 'Email and password required' });
            }

            // Check if user already exists
            const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
            if (existing[0]) {
                return res.status(400).json({ error: 'User already exists' });
            }

            const hashedPassword = await bcrypt.hash(password, 10);

            const [user] = await db.insert(users).values({
                email,
                name: name || email.split('@')[0],
                password_hash: hashedPassword,
            }).returning();

            const token = jwt.sign({ id: user.id }, config.jwtSecret, { expiresIn: '7d' });

            res.status(201).json({
                user: { id: user.id, email: user.email, name: user.name },
                token,
            });
        } catch (error) {
            console.error('Register error:', error);
            res.status(500).json({ error: 'Registration failed' });
        }
    },

    async login(req: Request, res: Response) {
        try {
            const { email, password } = req.body;

            if (!email || !password) {
                return res.status(400).json({ error: 'Email and password required' });
            }

            // Find user by email
            const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
            const user = result[0];

            if (!user) {
                return res.status(401).json({ error: 'Invalid credentials' });
            }

            if (!user.password_hash) {
                return res.status(401).json({ error: 'Please use Google login for this account' });
            }

            const isValid = await bcrypt.compare(password, user.password_hash);
            if (!isValid) {
                return res.status(401).json({ error: 'Invalid credentials' });
            }

            const token = jwt.sign({ id: user.id }, config.jwtSecret, { expiresIn: '7d' });

            res.json({
                user: { id: user.id, email: user.email, name: user.name, avatar_url: user.avatar_url },
                token,
            });
        } catch (error) {
            console.error('Login error:', error);
            res.status(500).json({ error: 'Login failed' });
        }
    },

    googleAuth(req: Request, res: Response, next: NextFunction) {
        // Initiate Google OAuth flow using passport
        passport.authenticate('google', {
            scope: ['profile', 'email'],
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
                const token = jwt.sign({ id: user.id }, config.jwtSecret, { expiresIn: '7d' });
                const userData = {
                    id: user.id,
                    email: user.email,
                    name: user.name,
                    avatar_url: user.avatar_url
                };

                // One-time code flow: no token in URL (secure)
                const code = issueAuthCode(token, userData);
                res.redirect(`${websiteUrl}/auth/callback?code=${code}`);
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

