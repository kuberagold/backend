const mongoose = require('mongoose');

// Senders staff have blocked from the public enquiry / appointment form (spam, fake bookings).
// kind: ip (network address), phone, email, or device (the random browser id from visitor tracking).
// expiresAt empty = blocked until removed; otherwise MongoDB deletes the entry at that time.
const blockedEntrySchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['ip', 'phone', 'email', 'device'], required: true },
    value: { type: String, required: true }, // normalized, see utils/blocklist.js
    reason: { type: String, default: '' },
    inquiry: { type: mongoose.Schema.Types.ObjectId, ref: 'Inquiry' }, // submission it was blocked from
    label: { type: String, default: '' }, // e.g. the name on that submission, for the list
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    expiresAt: { type: Date },
    attempts: { type: Number, default: 0 }, // submissions refused since blocking
    lastAttemptAt: { type: Date },
  },
  { timestamps: true, versionKey: false }
);

blockedEntrySchema.index({ kind: 1, value: 1 }, { unique: true });
blockedEntrySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('BlockedEntry', blockedEntrySchema);
