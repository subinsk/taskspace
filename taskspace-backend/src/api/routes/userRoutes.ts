import { Router } from 'express';
import { RequestHandler } from 'express';
import { authenticate } from '../middleware/auth';
import { emailLimiter } from '../middleware/limits';
import * as userController from '../controllers/userController';

const router = Router();

router.use(authenticate as RequestHandler);

router.get('/me', userController.getMe as RequestHandler);
router.post('/me/verify-email', emailLimiter, userController.resendVerification as RequestHandler);
router.get('/me/ungrouped-context', userController.getUngroupedContext as RequestHandler);
router.get('/me/active-context', userController.getActiveContext as RequestHandler);
router.put('/me/active-context', userController.putActiveContext as RequestHandler);

export default router;
