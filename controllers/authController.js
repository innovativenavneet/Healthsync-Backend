// it will handle signup , login and with google sign-in 
const User = require('../models/userModel');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const validator = require('validator');
const crypto = require('crypto');
const { sendEmail } = require('../services/emailService');
const { linkPatientAccount } = require('../services/patientAccountService');

const createToken = (user) => jwt.sign(
    { id: user._id, role: user.role },
    process.env.JWT_SECRET_KEY
);

const sendVerification = async (user) => {
    const token = crypto.randomBytes(32).toString('hex');
    user.emailVerificationTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    user.emailVerificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    user.emailVerificationSentAt = new Date();
    await user.save();

    await sendEmail({
        to: user.email,
        subject: 'Verify your HealthSync email',
        text: `Use this verification token in a POST request to /api/auth/verify-email with {"token":"${token}"}. The token expires in 24 hours.`
    }).catch(async (error) => {
        user.emailVerificationSentAt = undefined;
        await user.save();
        throw error;
    });
};

// Signup function
const signup = async (req, res) => {
    try {
        const { name, email, password, role } = req.body;

        if (!name) return res.status(400).json({ error: "Name is required" });
        if (!email) return res.status(400).json({ error: "Email is required" });
        if (!password) return res.status(400).json({ error: "Password is required" });
        if (!role) return res.status(400).json({ error: "Role is required" });
        if (!validator.isEmail(email)) return res.status(400).json({ error: "Invalid email format" });
        if (!['doctor', 'patient'].includes(role)) return res.status(400).json({ error: "Invalid role" });
        if (password.length < 5) return res.status(400).json({ error: "Password must be at least 5 characters" });

        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser) return res.status(400).json({ error: "Email already in use" });

        const hashedPassword = await bcrypt.hash(password, 10);
        const user = new User({
            name,
            email: normalizedEmail,
            password: hashedPassword,
            role,
            emailVerified: role === 'doctor'
        });
        await user.save();

        if (role === 'patient') await sendVerification(user);

        const token = createToken(user);
        res.status(201).json({
            message: role === 'patient' ? "Signup successful. Verify your email to access your patient record." : "Signup successful",
            token,
            verificationRequired: role === 'patient',
            user: { name, email: normalizedEmail, role }
        });
    } catch (err) {
        console.error('Signup failed:', err);
        res.status(500).json({ error: "Signup failed. Check email configuration and try again." });
    }
};

const login = async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email) return res.status(400).json({ error: "Email is required" });
        if (!password) return res.status(400).json({ error: "Password is required" });

        const user = await User.findOne({ email: email.trim().toLowerCase() });
        if (!user || !user.password || !(await bcrypt.compare(password, user.password)))
            return res.status(401).json({ error: 'Invalid credentials' });

        const token = createToken(user);
        res.status(200).json({
            message: "Login successful",
            token,
            verificationRequired: user.role === 'patient' && user.emailVerified !== true,
            user: { name: user.name, email: user.email, role: user.role }
        });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
};

const verifyEmail = async (req, res) => {
    try {
        const { token } = req.body;
        if (!token) return res.status(400).json({ error: 'Verification token is required' });

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const user = await User.findOne({
            emailVerificationTokenHash: tokenHash,
            emailVerificationExpiresAt: { $gt: new Date() }
        });

        if (!user) return res.status(400).json({ error: 'Verification token is invalid or expired' });

        user.emailVerified = true;
        user.emailVerificationTokenHash = undefined;
        user.emailVerificationExpiresAt = undefined;
        await user.save();
        await linkPatientAccount(user);

        res.json({ success: true, message: 'Email verified successfully' });
    } catch (err) {
        console.error('Email verification failed:', err);
        const status = err.code === 'PATIENT_LINK_CONFLICT' ? 409 : 500;
        res.status(status).json({ error: status === 409 ? err.message : 'Email verification failed' });
    }
};

const resendVerification = async (req, res) => {
    try {
        if (req.user.role !== 'patient') {
            return res.status(400).json({ error: 'Email verification is only required for patient accounts' });
        }

        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ error: 'User not found' });
        if (user.emailVerified === true) return res.status(400).json({ error: 'Email is already verified' });
        if (user.emailVerificationSentAt && Date.now() - user.emailVerificationSentAt.getTime() < 60_000) {
            return res.status(429).json({ error: 'Please wait before requesting another verification email' });
        }

        await sendVerification(user);
        res.json({ success: true, message: 'Verification email sent' });
    } catch (err) {
        console.error('Resending verification email failed:', err);
        res.status(500).json({ error: 'Failed to send verification email' });
    }
};

const googleLogin = async (req, res) => {
    try {
        const { token: googleToken, role } = req.body;
        if (!googleToken) return res.status(400).json({ error: "Google token is required" });

        const ticket = await client.verifyIdToken({
            idToken: googleToken,
            audience: process.env.GOOGLE_CLIENT_ID,
        });

        const payload = ticket.getPayload();
        if (!payload.email_verified) {
            return res.status(401).json({ error: 'Google account email is not verified' });
        }

        let user = await User.findOne({ email: payload.email.toLowerCase() });
        const isNewUser = !user;

        if (!user) {
            if (!['doctor', 'patient'].includes(role)) return res.status(400).json({ error: "A valid role is required for new users" });
            user = new User({
                name: payload.name,
                email: payload.email.toLowerCase(),
                googleId: payload.sub,
                role,
                emailVerified: true
            });
            await user.save();
        } else if (user.emailVerified !== true) {
            user.emailVerified = true;
            await user.save();
        }

        await linkPatientAccount(user);
        const token = createToken(user);
        res.status(200).json({
            message: isNewUser ? "Google signup successful" : "Google login successful",
            token,
            user: { name: user.name, email: user.email, role: user.role }
        });
    } catch (err) {
        console.error('Google authentication failed:', err);
        res.status(500).json({ error: "Google authentication failed" });
    }
};

module.exports = { signup, login, googleLogin, verifyEmail, resendVerification };