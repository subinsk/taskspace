import { Router } from 'express';
import { authController } from '../controllers/authController';
import { emailLimiter } from '../middleware/limits';

const router = Router();

router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/forgot-password', emailLimiter, authController.forgotPassword);
router.post('/reset-password', authController.resetPassword);
router.post('/verify-email', authController.verifyEmail);
router.get('/google', authController.googleAuth);
router.get('/google/callback', authController.googleCallback);
router.get('/exchange', authController.exchange);

export const authRoutes = router;
