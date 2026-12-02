const mongoose = require('mongoose');

// One document (key 'fenegosida'): the auto-update switch and the state of today's attempts.
const rateAutoUpdateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    enabled: { type: Boolean, default: false },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changedAt: Date,
    day: { type: String, default: '' }, // Nepal date the fields below belong to, YYYY-MM-DD
    // waiting: more attempts to come. The others end the day.
    status: { type: String, enum: ['waiting', 'published', 'staff', 'held', 'not_found'], default: 'waiting' },
    attempts: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: () => new Date(0) },
    log: [{ _id: false, at: Date, message: String }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('RateAutoUpdate', rateAutoUpdateSchema);
