import { rateLimit } from 'express-rate-limit';
import { config } from '../../config';

const perQuarterHour = { windowMs: 15 * 60 * 1000, standardHeaders: true, legacyHeaders: false };
const message = { error: 'Too many attempts. Please try again later.' };

/** Generous: the app polls and the extension syncs. */
export const apiLimiter = rateLimit({ ...perQuarterHour, max: config.rateLimitMax });

/** Counts failures only, to slow down guessing. */
export const authLimiter = rateLimit({ ...perQuarterHour, max: config.authRateLimitMax, skipSuccessfulRequests: true, message });

/** One budget for everything that sends an email. */
export const emailLimiter = rateLimit({ ...perQuarterHour, max: config.emailRateLimitMax, message });
