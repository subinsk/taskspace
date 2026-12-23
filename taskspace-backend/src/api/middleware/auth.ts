import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { config } from '../../config';
import { db } from '../../data/drizzle';
import { users } from '../../data/schema';

export interface AuthRequest extends Request {
    user?: {
        id: string;
    };
}

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).json({ error: 'No token provided' });
    }

    let payload: { id: string; iat: number };
    try {
        payload = jwt.verify(authHeader.split(' ')[1], config.jwtSecret) as typeof payload;
    } catch {
        return res.status(401).json({ error: 'Invalid token' });
    }

    // Outside the try: if the database is down this must be a server error. A 401 would sign people out.
    const [user] = await db.select({ validFrom: users.sessions_valid_from }).from(users).where(eq(users.id, payload.id));
    if (!user || (user.validFrom && payload.iat * 1000 < user.validFrom.getTime())) {
        return res.status(401).json({ error: 'Please sign in again' });
    }
    req.user = { id: payload.id };
    next();
};
