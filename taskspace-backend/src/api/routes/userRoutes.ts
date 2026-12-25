import { Router } from 'express';
import { RequestHandler } from 'express';
import { authenticate } from '../middleware/auth';
import { changesOnly, unlessChanged } from '../middleware/changes';
import { emailLimiter } from '../middleware/limits';
import * as userController from '../controllers/userController';

const router = Router();

router.use(authenticate as RequestHandler);

router.get('/me', userController.getMe as RequestHandler);
router.post('/me/verify-email', emailLimiter, userController.resendVerification as RequestHandler);
router.get('/me/ungrouped-context', unlessChanged(), userController.getUngroupedContext as RequestHandler);
router.get('/me/active-context', unlessChanged('context'), userController.getActiveContext as RequestHandler);
router.put('/me/active-context', changesOnly('context'), userController.putActiveContext as RequestHandler);

export default router;
