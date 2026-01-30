import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';

const app = express();

// Rate Limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // Limit each IP to 100 requests per windowMs
    standardHeaders: true,
    legacyHeaders: false,
});

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));
app.use('/api', limiter); // Apply to API routes

import './config/passport'; // Init strategies
import passport from 'passport';
import workspaceRoutes from './api/routes/workspaceRoutes';
import syncRoutes from './api/routes/syncRoutes';
import { authRoutes } from './api/routes/authRoutes';

// Passport initialization
app.use(passport.initialize());

// Health Check
app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Auth Callback Page - Serves HTML that extension will load
app.get('/auth/callback', (req, res) => {
    const { token, user } = req.query;
    res.send(`
        <!DOCTYPE html>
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
                <div class="container">
                    <h1>✓ Authentication Successful</h1>
                    <div class="spinner"></div>
                    <p>Redirecting back to TaskSpace...</p>
                </div>
                <script>
                    (function() {
                        const token = '${token}';
                        const userStr = '${user}';
                        
                        if (token && userStr) {
                            try {
                                const userData = JSON.parse(decodeURIComponent(userStr));
                                
                                // Send message to extension via localStorage (extension can listen)
                                localStorage.setItem('taskspace_auth_token', token);
                                localStorage.setItem('taskspace_user', JSON.stringify(userData));
                                
                                // Also try to send message to opener window if it exists
                                if (window.opener && !window.opener.closed) {
                                    window.opener.postMessage({
                                        type: 'TASKSPACE_AUTH_SUCCESS',
                                        token: token,
                                        user: userData
                                    }, '*');
                                }
                                
                                // Close this window after a short delay
                                setTimeout(() => {
                                    window.close();
                                    // If window.close() doesn't work (some browsers block it), show success message
                                    if (!window.closed) {
                                        document.querySelector('.container').innerHTML = 
                                            '<h1>✓ Success!</h1><p>You can close this window and return to TaskSpace.</p>';
                                    }
                                }, 1500);
                            } catch (error) {
                                console.error('Error processing auth data:', error);
                                document.querySelector('.container').innerHTML = 
                                    '<h1>⚠ Error</h1><p>Please close this window and try again.</p>';
                            }
                        } else {
                            console.error('Missing token or user data');
                            document.querySelector('.container').innerHTML = 
                                '<h1>⚠ Error</h1><p>Authentication data missing. Please try again.</p>';
                        }
                    })();
                </script>
            </body>
        </html>
    `);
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
app.use('/api/v1/workspaces', workspaceRoutes);
app.use('/api/v1/sync', syncRoutes);

export default app;
