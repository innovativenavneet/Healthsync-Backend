const express = require('express');
const router = express.Router();
const { signup, login, googleLogin, verifyEmail, resendVerification, refresh, logout, me } = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');

router.post('/signup',signup);
router.post('/login',login);
router.post('/googleLogin',googleLogin);
router.post('/verify-email', verifyEmail);
router.post('/resend-verification', requireAuth, resendVerification);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.get('/me', requireAuth, me);

module.exports= router;