import type { NextFunction, RequestHandler, Response } from 'express';
import { changed, versionOf, type Part } from '../../data/changes';
import type { AuthRequest } from './auth';

const READS = ['GET', 'HEAD', 'OPTIONS'];

/** Count every signed-in write as a change to `spaces`, unless its route says otherwise with changesOnly(). */
export function countChange(req: AuthRequest, res: Response): void {
    if (READS.includes(req.method)) return;
    const end = res.end;
    // By now the change is stored, and the person does not have the answer yet. Failures count too: some may be half done
    res.end = function (this: Response, ...args: unknown[]) {
        changed(res.locals.changes ?? 'spaces', req.user!.id);
        return (end as (...a: unknown[]) => Response).apply(this, args);
    } as typeof res.end;
}

/** This route changes nothing but this, which nobody else can see. */
export const changesOnly = (part: Exclude<Part, 'spaces'>): RequestHandler => (_req, res, next) => {
    res.locals.changes = part;
    next();
};

/**
 * Browsers keep the last answer and ask whether it still holds. If nothing changed since, say so without looking in
 * the database. Name every part the answer depends on besides `spaces`.
 */
export const unlessChanged = (...parts: Exclude<Part, 'spaces'>[]): RequestHandler => (req, res: Response, next: NextFunction) => {
    // Read before the data: a change in between then makes the browser look once more, instead of missing it
    res.set({ ETag: `W/"${versionOf((req as AuthRequest).user!.id, ...parts)}"`, 'Cache-Control': 'private, no-cache' });
    res.vary('Authorization');
    if (req.fresh) return void res.status(304).end();

    const json = res.json;
    res.json = function (this: Response, body: unknown) {
        if (res.statusCode !== 200) res.removeHeader('ETag'); // an error must not be kept as the answer
        return json.call(this, body);
    };
    next();
};
