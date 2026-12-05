const mongoose = require('mongoose');

// Who gets an email for each kind of website activity. One document holds every rule.
const ruleSchema = new mongoose.Schema(
  {
    key: { type: String, required: true }, // see EVENTS in utils/emailNotify.js
    enabled: { type: Boolean, default: true },
    to: [{ type: String, trim: true, lowercase: true }],
    cc: [{ type: String, trim: true, lowercase: true }],
    bcc: [{ type: String, trim: true, lowercase: true }],
    // Also email the customer (enquiries and appointments only)
    customerCopy: { type: Boolean, default: false },
    // Unusual activity only: lowest severity that is emailed
    minSeverity: { type: String, enum: ['info', 'low', 'medium', 'high'], default: 'medium' },
  },
  { _id: false }
);

const emailSettingSchema = new mongoose.Schema(
  {
    rules: [ruleSchema],
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('EmailSetting', emailSettingSchema);
