import { Router, RequestHandler } from 'express';
import { acceptInvite, getInvite } from '../controllers/sharingController';
import { authenticate } from '../middleware/auth';

const router = Router();

router.use(authenticate as RequestHandler);

router.get('/:token', getInvite as RequestHandler);
router.post('/:token/accept', acceptInvite as RequestHandler);

export default router;
