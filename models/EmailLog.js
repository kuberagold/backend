const mongoose = require('mongoose');

// Every notification email the website tried to send, kept for 90 days
const emailLogSchema = new mongoose.Schema(
  {
    event: { type: String, required: true },
    audience: { type: String, enum: ['staff', 'customer', 'test', 'manual'], default: 'staff' },
    subject: { type: String, default: '' },
    to: [String],
    cc: [String],
    bcc: [String],
    status: { type: String, enum: ['sent', 'failed', 'skipped'], required: true },
    error: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

emailLogSchema.index({ createdAt: -1 });
emailLogSchema.index({ event: 1, createdAt: -1 });
emailLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600, name: 'expire_after_90_days' });

module.exports = mongoose.model('EmailLog', emailLogSchema);
