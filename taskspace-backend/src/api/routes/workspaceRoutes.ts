import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as workspaceController from '../controllers/workspaceController';

const router = Router();

router.use(authenticate as RequestHandler);

import { RequestHandler } from 'express';

router.get('/', workspaceController.getWorkspaces as RequestHandler);
router.post('/', workspaceController.createWorkspace as RequestHandler);

export default router;
