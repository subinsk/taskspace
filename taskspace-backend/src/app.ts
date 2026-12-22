import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { sql } from 'drizzle-orm';
import { db } from './data/drizzle';
import { config } from './config';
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

// Rate Limiting (generous for app usage: workspaces, tree, active-context, etc.)
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: config.rateLimitMax, // requests per 15 min per IP
    standardHeaders: true,
    legacyHeaders: false,
});
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: config.authRateLimitMax,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please try again later.' },
});

// Request ID for tracing (use before morgan so logs include it)
app.use(requestId);

morgan.token('request-id', (req: express.Request & { id?: string }) => req.id ?? '-');
app.use(morgan('[:request-id] :method :url :status :response-time ms - :res[content-length]'));

app.use(express.json());
app.use('/api', limiter); // Apply to API routes

import './config/passport'; // Init strategies
import passport from 'passport';
import workspaceRoutes from './api/routes/workspaceRoutes';
import syncRoutes from './api/routes/syncRoutes';
import userRoutes from './api/routes/userRoutes';
import { authRoutes } from './api/routes/authRoutes';

// Passport initialization
app.use(passport.initialize());

// FIX #25: Health check with DB ping
app.get('/health', async (_req, res) => {
    let dbStatus: 'ok' | 'error' = 'ok';
    try {
        await db.execute(sql`SELECT 1`);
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

app.use(['/api/v1/auth/login', '/api/v1/auth/register'], authLimiter);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/workspaces', workspaceRoutes);
app.use('/api/v1/sync', syncRoutes);

export default app;
