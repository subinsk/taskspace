import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';

const HEADER = 'x-request-id';

export interface RequestWithId extends Request {
    id?: string;
}

export function requestId(req: RequestWithId, res: Response, next: NextFunction): void {
    const incoming = req.headers[HEADER];
    const id = typeof incoming === 'string' && incoming.trim() ? incoming.trim() : randomUUID();
    req.id = id;
    res.setHeader(HEADER, id);
    next();
}
