import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { sql } from 'drizzle-orm';
import { db } from './data/drizzle';
import { config } from './config';
import { errorHandler } from './api/errors';
import { apiLimiter, authLimiter } from './api/middleware/limits';
import { requestId } from './api/middleware/requestId';

const app = express();
app.set('trust proxy', config.trustProxy);

// Security headers
app.use(helmet());

// CORS: restrict origin in production (FRONTEND_ORIGIN or WEBSITE_URL); allow all in development
app.use(cors({
    origin: config.corsOrigin,
    credentials: true,
}));

// Request ID for tracing (use before morgan so logs include it)
app.use(requestId);

morgan.token('request-id', (req: express.Request & { id?: string }) => req.id ?? '-');
// Whoever has the link can join, so it must not end up in the logs
morgan.token('safe-url', (req: express.Request) => req.originalUrl.replace(/(\/invites\/)[^/?]+/, '$1…'));
app.use(morgan('[:request-id] :method :safe-url :status :response-time ms - :res[content-length]'));

app.use(express.json({ limit: '1mb' })); // notes can be long
app.use('/api', apiLimiter); // Apply to API routes

import './config/passport'; // Init strategies
import passport from 'passport';
import workspaceRoutes from './api/routes/workspaceRoutes';
import syncRoutes from './api/routes/syncRoutes';
import userRoutes from './api/routes/userRoutes';
import inviteRoutes from './api/routes/inviteRoutes';
import searchRoutes from './api/routes/searchRoutes';
import { authRoutes } from './api/routes/authRoutes';

// Passport initialization
app.use(passport.initialize());

// Proves to Google who owns this address, so its sign-in page can show TaskSpace's name. Keep it, or the name goes away
const googleProof = 'googlee23b48f13a026003.html';
app.get(`/${googleProof}`, (_req, res) => {
    res.type('html').send(`google-site-verification: ${googleProof}`);
});

// Render asks this every few seconds, and a database that keeps being asked never goes to sleep. So once the database
// has answered, only the server itself is checked: restarting it would not bring a database back. /health?db always asks.
let databaseReached = false;
app.get('/health', async (req, res) => {
    if (databaseReached && !('db' in req.query)) {
        return void res.json({ status: 'ok', timestamp: new Date().toISOString() });
    }
    let dbStatus: 'ok' | 'error' = 'ok';
    try {
        await db.execute(sql`SELECT 1`);
        databaseReached = true;
    } catch {
        dbStatus = 'error';
    }
    const status = dbStatus === 'ok' ? 'ok' : 'degraded';
    res.status(dbStatus === 'ok' ? 200 : 503).json({
        status,
        db: dbStatus,
        timestamp: new Date().toISOString(),
    });
});

app.use(['/api/v1/auth/login', '/api/v1/auth/register', '/api/v1/auth/reset-password'], authLimiter);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/workspaces', workspaceRoutes);
app.use('/api/v1/sync', syncRoutes);
app.use('/api/v1/invites', inviteRoutes);
app.use('/api/v1/search', searchRoutes);

app.use(errorHandler);

export default app;
