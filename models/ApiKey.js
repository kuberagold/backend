const mongoose = require('mongoose');

// Keys for the price API. Only a SHA-256 fingerprint is stored, so a key cannot be read back
// from the database; it is shown once, when the superadmin creates it.
const apiKeySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 }, // who uses it
    hash: { type: String, required: true, unique: true, select: false },
    hint: { type: String, required: true }, // first characters, to recognise the key
    isActive: { type: Boolean, default: true },
    uses: { type: Number, default: 0 },
    lastUsedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ApiKey', apiKeySchema);
