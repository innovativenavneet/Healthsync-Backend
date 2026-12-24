const mongoose = require('mongoose');

const refreshTokenSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    familyId: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true, index: true },
    usedAt: Date,
    replacedByHash: String,
    revokedAt: Date,
}, { timestamps: true });

module.exports = mongoose.model('RefreshToken', refreshTokenSchema);
