const User = require('../models/userModel');
const RefreshToken = require('../models/refreshTokenModel');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const validator = require('validator');
const crypto = require('crypto');
const { sendEmail } = require('../services/emailService');
const { linkPatientAccount } = require('../services/patientAccountService');
const { setAuthCookies, clearAuthCookies, REFRESH_COOKIE_MAX_AGE } = require('../services/authCookieService');

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const createAccessToken = (user) => jwt.sign(
    { sub: String(user._id), role: user.role },
    process.env.JWT_SECRET_KEY,
    { algorithm: 'HS256', expiresIn: '15m' }
);

const publicUser = (user) => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
});

const issueSession = async (res, user, familyId = crypto.randomUUID()) => {
    const refreshToken = crypto.randomBytes(64).toString('base64url');
    const refreshTokenHash = hashToken(refreshToken);
    await RefreshToken.create({
        userId: user._id,
        tokenHash: refreshTokenHash,
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_COOKIE_MAX_AGE),
    });
    setAuthCookies(res, createAccessToken(user), refreshToken);
    return refreshToken;
};

const sendVerification = async (user) => {
    const token = crypto.randomBytes(32).toString('hex');
    user.emailVerificationTokenHash = hashToken(token);
    user.emailVerificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    user.emailVerificationSentAt = new Date();
    await user.save();

    await sendEmail({
        to: user.email,
        subject: 'Verify your HealthSync email',
        text: `Use this verification token in a POST request to /api/auth/verify-email with {"token":"${token}"}. The token expires in 24 hours.`,
    }).catch(async (error) => {
        user.emailVerificationSentAt = undefined;
        await user.save();
        throw error;
    });
};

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
        if (await User.findOne({ email: normalizedEmail })) return res.status(400).json({ error: "Email already in use" });

        const user = new User({
            name,
            email: normalizedEmail,
            password: await bcrypt.hash(password, 10),
            role,
            emailVerified: role === 'doctor',
        });
        await user.save();

        if (role === 'patient') await sendVerification(user);
        await issueSession(res, user);

        res.status(201).json({
            message: role === 'patient' ? "Signup successful. Verify your email to access your patient record." : "Signup successful",
            verificationRequired: role === 'patient',
            user: publicUser(user),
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

        await issueSession(res, user);
        res.status(200).json({
            message: "Login successful",
            verificationRequired: user.role === 'patient' && user.emailVerified !== true,
            user: publicUser(user),
        });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
};

const verifyEmail = async (req, res) => {
    try {
        const { token } = req.body;
        if (!token) return res.status(400).json({ error: 'Verification token is required' });
        const tokenHash = hashToken(token);
        const user = await User.findOne({
            emailVerificationTokenHash: tokenHash,
            emailVerificationExpiresAt: { $gt: new Date() },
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
        if (req.user.role !== 'patient') return res.status(400).json({ error: 'Email verification is only required for patient accounts' });
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ error: 'User not found' });
        if (user.emailVerified === true) return res.status(400).json({ error: 'Email is already verified' });
        if (user.emailVerificationSentAt && Date.now() - user.emailVerificationSentAt.getTime() < 60_000)
            return res.status(429).json({ error: 'Please wait before requesting another verification email' });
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
        const ticket = await client.verifyIdToken({ idToken: googleToken, audience: process.env.GOOGLE_CLIENT_ID });
        const payload = ticket.getPayload();
        if (!payload.email_verified) return res.status(401).json({ error: 'Google account email is not verified' });

        let user = await User.findOne({ email: payload.email.toLowerCase() });
        const isNewUser = !user;
        if (!user) {
            if (!['doctor', 'patient'].includes(role)) return res.status(400).json({ error: "A valid role is required for new users" });
            user = new User({ name: payload.name, email: payload.email.toLowerCase(), googleId: payload.sub, role, emailVerified: true });
            await user.save();
        } else if (user.emailVerified !== true) {
            user.emailVerified = true;
            await user.save();
        }
        await linkPatientAccount(user);
        await issueSession(res, user);
        res.status(200).json({
            message: isNewUser ? "Google signup successful" : "Google login successful",
            user: publicUser(user),
        });
    } catch (err) {
        console.error('Google authentication failed:', err);
        res.status(500).json({ error: "Google authentication failed" });
    }
};

const refresh = async (req, res) => {
    const refreshToken = req.cookies?.refresh;
    if (!refreshToken) {
        clearAuthCookies(res);
        return res.status(401).json({ error: 'Refresh token missing' });
    }

    const tokenHash = hashToken(refreshToken);
    const existing = await RefreshToken.findOne({ tokenHash });
    if (!existing) {
        clearAuthCookies(res);
        return res.status(401).json({ error: 'Refresh token invalid' });
    }
    if (existing.usedAt || existing.revokedAt) {
        await RefreshToken.updateMany({ familyId: existing.familyId, revokedAt: null }, { $set: { revokedAt: new Date() } });
        clearAuthCookies(res);
        return res.status(401).json({ error: 'Refresh token reuse detected' });
    }
    if (existing.expiresAt <= new Date()) {
        clearAuthCookies(res);
        return res.status(401).json({ error: 'Refresh token expired' });
    }

    const usedAt = new Date();
    const rotated = await RefreshToken.findOneAndUpdate(
        { _id: existing._id, usedAt: null, revokedAt: null, expiresAt: { $gt: usedAt } },
        { $set: { usedAt } },
        { new: true }
    );
    if (!rotated) {
        clearAuthCookies(res);
        return res.status(401).json({ error: 'Refresh token is no longer active' });
    }

    const user = await User.findById(existing.userId);
    if (!user) {
        await RefreshToken.updateMany({ familyId: existing.familyId }, { $set: { revokedAt: new Date() } });
        clearAuthCookies(res);
        return res.status(401).json({ error: 'User not found' });
    }

    const newRefreshToken = crypto.randomBytes(64).toString('base64url');
    const newHash = hashToken(newRefreshToken);
    try {
        await RefreshToken.create({
            userId: user._id,
            tokenHash: newHash,
            familyId: existing.familyId,
            expiresAt: new Date(Date.now() + REFRESH_COOKIE_MAX_AGE),
        });
        rotated.replacedByHash = newHash;
        await rotated.save();
    } catch (error) {
        await RefreshToken.updateMany({ familyId: existing.familyId }, { $set: { revokedAt: new Date() } });
        clearAuthCookies(res);
        return res.status(500).json({ error: 'Failed to rotate refresh token' });
    }
    setAuthCookies(res, createAccessToken(user), newRefreshToken);
    res.status(200).json({ user: publicUser(user) });
};

const logout = async (req, res) => {
    const refreshToken = req.cookies?.refresh;
    if (refreshToken) {
        const existing = await RefreshToken.findOne({ tokenHash: hashToken(refreshToken) });
        if (existing) await RefreshToken.updateMany({ familyId: existing.familyId }, { $set: { revokedAt: new Date() } });
    }
    clearAuthCookies(res);
    res.status(204).send();
};

const me = async (req, res) => {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    res.json({ user: publicUser(user) });
};

module.exports = { signup, login, googleLogin, verifyEmail, resendVerification, refresh, logout, me };
