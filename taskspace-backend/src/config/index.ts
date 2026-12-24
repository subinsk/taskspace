import dotenv from 'dotenv';

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

function requireEnv(name: string): string {
    const value = process.env[name];
    if (isProduction && (!value || value.trim() === '')) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value?.trim() || '';
}

const jwtSecretRaw = requireEnv('JWT_SECRET') || 'dev-secret';

export const config = {
    nodeEnv,
    isProduction,
    port: parseInt(process.env.PORT || '3001', 10),
    /** Requests per 15 min per IP. The app polls and the extension syncs, so a normal day needs headroom. */
    rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '3000', 10),
    /** Failed login and sign-up attempts per 15 min per IP, to slow down password guessing. */
    authRateLimitMax: parseInt(process.env.AUTH_RATE_LIMIT_MAX || '30', 10),
    /** Requests that send an email, per 15 min per IP, so nobody can flood an inbox through us. */
    emailRateLimitMax: parseInt(process.env.EMAIL_RATE_LIMIT_MAX || '20', 10),
    /** Reverse proxies in front of the server. Needed to see the visitor's own IP; must be 0 when there are none. */
    trustProxy: parseInt(process.env.TRUST_PROXY || (isProduction ? '1' : '0'), 10),
    jwtSecret: jwtSecretRaw,
    websiteUrl: process.env.WEBSITE_URL || 'http://localhost:3000',
    /** CORS allowed origin. Production: FRONTEND_ORIGIN or websiteUrl; dev: allow all (true). */
    corsOrigin: (() => {
        const url = process.env.FRONTEND_ORIGIN?.trim() || process.env.CORS_ORIGIN?.trim() || process.env.WEBSITE_URL?.trim() || 'http://localhost:3000';
        return isProduction ? url : true;
    })(),
    // Optional email, e.g. smtps://user:password@smtp.example.com:465
    smtpUrl: process.env.SMTP_URL?.trim() || '',
    emailFrom: process.env.EMAIL_FROM?.trim() || 'TaskSpace <taskspace@localhost>',
    // Optional OAuth
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    /** PASSWORD_SIGN_UP=0: new accounts only with Google. Accounts that have a password can still sign in with it. */
    passwordSignUp: process.env.PASSWORD_SIGN_UP?.trim() !== '0',
} as const;

if (config.isProduction && (config.jwtSecret === 'dev-secret' || config.jwtSecret.length < 32)) {
    throw new Error('JWT_SECRET must be set and at least 32 characters in production');
}

if (config.isProduction && config.smtpUrl && !process.env.EMAIL_FROM?.trim()) {
    throw new Error('EMAIL_FROM must be set when SMTP_URL is set');
}

export type Config = typeof config;
