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
    port: parseInt(process.env.PORT || '3000', 10),
    jwtSecret: jwtSecretRaw,
    websiteUrl: process.env.WEBSITE_URL || 'http://localhost:3000',
    /** CORS allowed origin. Production: FRONTEND_ORIGIN or websiteUrl; dev: allow all (true). */
    corsOrigin: (() => {
        const url = process.env.FRONTEND_ORIGIN?.trim() || process.env.WEBSITE_URL?.trim() || 'http://localhost:3000';
        return isProduction ? url : true;
    })(),
    // Optional OAuth
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
} as const;

if (config.isProduction && (config.jwtSecret === 'dev-secret' || config.jwtSecret.length < 32)) {
    throw new Error('JWT_SECRET must be set and at least 32 characters in production');
}

export type Config = typeof config;
