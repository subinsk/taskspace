import { Router, RequestHandler } from 'express';
import { authenticate } from '../middleware/auth';
import { changesOnly, unlessChanged } from '../middleware/changes';
import { emailLimiter } from '../middleware/limits';
import * as content from '../controllers/spaceContentController';
import * as sharing from '../controllers/sharingController';
import * as workspaceController from '../controllers/workspaceController';

const router = Router();

router.use(authenticate as RequestHandler);

router.get('/', unlessChanged(), workspaceController.getWorkspaces as RequestHandler);
router.post('/', workspaceController.createWorkspace as RequestHandler);
router.patch('/:workspaceId', workspaceController.renameWorkspace as RequestHandler);
router.delete('/:workspaceId', workspaceController.deleteWorkspace as RequestHandler);
router.get('/:workspaceId/tree', unlessChanged('tabs'), workspaceController.getWorkspaceTree as RequestHandler);

router.get('/:workspaceId/groups', unlessChanged(), workspaceController.getWorkspaceGroups as RequestHandler);
router.post('/:workspaceId/groups', workspaceController.createGroup as RequestHandler);
router.patch('/:workspaceId/groups/:groupId', workspaceController.renameGroup as RequestHandler);
router.delete('/:workspaceId/groups/:groupId', workspaceController.deleteGroup as RequestHandler);

router.post('/:workspaceId/groups/:groupId/tabs', changesOnly('tabs'), workspaceController.createTab as RequestHandler);
router.patch('/:workspaceId/tabs/:tabId', changesOnly('tabs'), workspaceController.updateTab as RequestHandler);
router.delete('/:workspaceId/tabs/:tabId', changesOnly('tabs'), workspaceController.deleteTab as RequestHandler);

router.get('/:workspaceId/groups/:groupId/sessions', content.getSessions as RequestHandler);
router.post('/:workspaceId/groups/:groupId/sessions/:sessionId/restore', changesOnly('tabs'), content.restoreSession as RequestHandler);

router.get('/:workspaceId/links', unlessChanged(), content.getLinks as RequestHandler);
router.post('/:workspaceId/links', content.addLinks as RequestHandler);
router.patch('/:workspaceId/links/:linkId', content.renameLink as RequestHandler);
router.delete('/:workspaceId/links/:linkId', content.deleteLink as RequestHandler);

router.get('/:workspaceId/notes', unlessChanged(), content.getNotes as RequestHandler);
router.put('/:workspaceId/notes', content.putNotes as RequestHandler);

router.get('/:workspaceId/members', sharing.getMembers as RequestHandler);
router.delete('/:workspaceId/members/:userId', sharing.removeMember as RequestHandler);
router.post('/:workspaceId/invites', emailLimiter, sharing.createInvite as RequestHandler);
router.delete('/:workspaceId/invites/:inviteId', sharing.deleteInvite as RequestHandler);

export default router;
