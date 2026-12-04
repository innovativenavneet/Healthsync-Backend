const express = require('express');
const router = express.Router();
const { signup, login, googleLogin, verifyEmail, resendVerification } = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');

router.post('/signup',signup);
router.post('/login',login);
router.post('/googleLogin',googleLogin);
router.post('/verify-email', verifyEmail);
router.post('/resend-verification', requireAuth, resendVerification);

module.exports= router;