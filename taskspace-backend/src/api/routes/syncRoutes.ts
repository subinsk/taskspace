import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { unlessChanged } from '../middleware/changes';
import * as syncController from '../controllers/syncController';

const router = Router();

router.use(authenticate as RequestHandler);

import { RequestHandler } from 'express';

// FIX #22: Require X-Client header for mutate (CSRF-style: only known clients)
const MUTATE_CLIENT_HEADER = 'x-client';
const ALLOWED_MUTATE_CLIENTS = ['TaskSpace-Extension', 'TaskSpace-Website'];

function requireMutateClient(req: Request, res: Response, next: NextFunction) {
    const client = req.headers[MUTATE_CLIENT_HEADER] as string | undefined;
    if (client && ALLOWED_MUTATE_CLIENTS.includes(client)) {
        next();
        return;
    }
    res.status(403).json({ error: 'Invalid or missing client identifier' });
}

router.post('/mutate', requireMutateClient, syncController.handleMutations as RequestHandler);
router.get('/pull', unlessChanged('tabs'), syncController.pullDelta as RequestHandler);

export default router;
