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
    max: 500, // 500 requests per 15 min per IP
    standardHeaders: true,
    legacyHeaders: false,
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

// Auth Callback Page - Serves HTML that extension will load
app.get('/auth/callback', (req, res) => {
    const { token, user } = req.query;

    // Embed token and user as JSON in a data element — never interpolated into JS code.
    // This prevents XSS regardless of what characters are in the values.
    const safePayload = JSON.stringify({
        token: typeof token === 'string' ? token : '',
        user: typeof user === 'string' ? user : '',
    });

    res.send(`<!DOCTYPE html>
<html>
    <head>
        <title>Authentication Successful</title>
        <style>
            body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                display: flex;
                align-items: center;
                justify-content: center;
                height: 100vh;
                margin: 0;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            }
            .container {
                text-align: center;
                background: white;
                padding: 3rem;
                border-radius: 1rem;
                box-shadow: 0 20px 60px rgba(0,0,0,0.3);
            }
            h1 { color: #333; margin-bottom: 1rem; }
            p { color: #666; }
            .spinner {
                border: 3px solid #f3f3f3;
                border-top: 3px solid #667eea;
                border-radius: 50%;
                width: 40px;
                height: 40px;
                animation: spin 1s linear infinite;
                margin: 2rem auto;
            }
            @keyframes spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
            }
        </style>
    </head>
    <body>
        <div class="container" id="container">
            <h1>&#10003; Authentication Successful</h1>
            <div class="spinner"></div>
            <p>Redirecting back to TaskSpace...</p>
        </div>
        <!-- Auth payload stored as JSON data — never interpolated into JS code -->
        <script type="application/json" id="auth-payload">${safePayload}</script>
        <script>
            (function() {
                try {
                    var raw = document.getElementById('auth-payload').textContent;
                    var payload = JSON.parse(raw);
                    var token = payload.token;
                    var userStr = payload.user;

                    if (token && userStr) {
                        var userData = JSON.parse(decodeURIComponent(userStr));

                        localStorage.setItem('taskspace_auth_token', token);
                        localStorage.setItem('taskspace_user', JSON.stringify(userData));

                        if (window.opener && !window.opener.closed) {
                            window.opener.postMessage({
                                type: 'TASKSPACE_AUTH_SUCCESS',
                                token: token,
                                user: userData
                            }, window.location.origin);
                        }

                        setTimeout(function() {
                            window.close();
                            if (!window.closed) {
                                document.getElementById('container').innerHTML =
                                    '<h1>&#10003; Success!</h1><p>You can close this window and return to TaskSpace.</p>';
                            }
                        }, 1500);
                    } else {
                        document.getElementById('container').innerHTML =
                            '<h1>&#9888; Error</h1><p>Authentication data missing. Please try again.</p>';
                    }
                } catch (error) {
                    console.error('Error processing auth data:', error);
                    document.getElementById('container').innerHTML =
                        '<h1>&#9888; Error</h1><p>Please close this window and try again.</p>';
                }
            })();
        </script>
    </body>
</html>`);
});

// Auth Success Page (Simple static response for now)
app.get('/auth/success', (req, res) => {
    res.send(`
        <html>
            <body>
                <h1>Authentication Successful</h1>
                <p>You can close this window now.</p>
                <script>
                    // Extension can inject script to read this or read URL
                </script>
            </body>
        </html>
    `);
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/workspaces', workspaceRoutes);
app.use('/api/v1/sync', syncRoutes);

export default app;
