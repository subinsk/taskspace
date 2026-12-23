import { Router, RequestHandler } from 'express';
import { search } from '../controllers/searchController';
import { authenticate } from '../middleware/auth';

const router = Router();

router.get('/', authenticate as RequestHandler, search as RequestHandler);

export default router;
