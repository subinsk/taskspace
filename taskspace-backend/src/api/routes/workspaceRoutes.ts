import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as workspaceController from '../controllers/workspaceController';

const router = Router();

router.use(authenticate as RequestHandler);

import { RequestHandler } from 'express';

router.get('/', workspaceController.getWorkspaces as RequestHandler);
router.post('/', workspaceController.createWorkspace as RequestHandler);
router.get('/:workspaceId/groups', workspaceController.getWorkspaceGroups as RequestHandler);
router.post('/:workspaceId/groups', workspaceController.createGroup as RequestHandler);
router.get('/:workspaceId/tree', workspaceController.getWorkspaceTree as RequestHandler);
router.delete('/:workspaceId/groups/:groupId', workspaceController.deleteGroup as RequestHandler);
router.post('/:workspaceId/groups/:groupId/tabs', workspaceController.createTab as RequestHandler);
router.patch('/:workspaceId/tabs/:tabId', workspaceController.updateTab as RequestHandler);
router.delete('/:workspaceId/tabs/:tabId', workspaceController.deleteTab as RequestHandler);

export default router;
