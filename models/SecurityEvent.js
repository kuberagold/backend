const mongoose = require('mongoose');

// Unusual activity worth a look: failed or blocked logins, request floods, very fast browsing,
// staff sign-ins from a new place or device. Repeats of the same event from the same network
// within one hour are counted on one record instead of creating many.
const securityEventSchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    severity: { type: String, enum: ['info', 'low', 'medium', 'high'], default: 'medium' },
    status: { type: String, enum: ['open', 'reviewed'], default: 'open' },
    bucket: { type: Date, required: true }, // start of the hour the event belongs to
    count: { type: Number, default: 1 },
    firstAt: { type: Date, default: Date.now },
    lastAt: { type: Date, default: Date.now },
    ip: { type: String, default: '' },
    country: { type: String, default: '' },
    countryName: { type: String, default: '' },
    city: { type: String, default: '' },
    device: { type: String, default: '' },
    browser: { type: String, default: '' },
    os: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    email: { type: String, default: '' }, // account the attempt was made for
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    path: { type: String, default: '' },
    detail: { type: String, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { versionKey: false }
);

securityEventSchema.index({ type: 1, ip: 1, email: 1, bucket: 1 }, { unique: true });
securityEventSchema.index({ status: 1, severity: 1 });
securityEventSchema.index({ user: 1, type: 1 });
// Kept for 180 days
securityEventSchema.index({ lastAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600, name: 'expire_after_180_days' });

module.exports = mongoose.model('SecurityEvent', securityEventSchema);
