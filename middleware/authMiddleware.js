const jwt = require('jsonwebtoken');

const requireAuth = (req, res, next) => {
    const token = req.cookies?.access;
    if (!token) return res.status(401).json({ error: 'No token provided' });

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY, { algorithms: ['HS256'] });
        req.user = { id: decoded.sub, sub: decoded.sub, role: decoded.role };
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Invalid token' });
    }
};

// Role-based middleware
const requireRole = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
        return res.status(403).json({ error: 'Forbidden: Insufficient role' });
    }
    next();
};

module.exports = { requireAuth, requireRole };