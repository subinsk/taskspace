import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as syncController from '../controllers/syncController';

const router = Router();

router.use(authenticate as RequestHandler);

import { RequestHandler } from 'express';

router.post('/mutate', syncController.handleMutations as RequestHandler);
router.get('/pull', syncController.pullDelta as RequestHandler);

export default router;
