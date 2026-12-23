import type { ErrorRequestHandler } from 'express';

/** Throw from a route to answer with this status and message. */
export class HttpError extends Error {
    constructor(readonly status: number, message: string, readonly extra: object = {}) {
        super(message);
    }
}

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) {
        return void res.status(err.status).json({ error: err.message, ...err.extra });
    }
    const { code = '' } = err?.cause ?? err ?? {};
    // An id that is not a UUID cannot exist
    if (code === '22P02') return void res.status(404).json({ error: 'Not found' });
    // Postgres: a value that cannot be stored, or a missing one
    if (/^22/.test(code) || code === '23502') return void res.status(400).json({ error: 'Invalid value' });
    // Set by the body parser, e.g. for invalid JSON
    if (err?.status >= 400 && err.status < 500) return void res.status(err.status).json({ error: err.message });
    console.error(`${req.method} ${req.route?.path ?? ''} failed:`, err);
    res.status(500).json({ error: 'Internal Server Error' });
};
