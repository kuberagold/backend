const mongoose = require('mongoose');

// A gold news headline from another publisher: title, date and link only, never their article text
const goldNewsSchema = new mongoose.Schema(
  {
    link: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    publishedAt: { type: Date, required: true },
    hidden: { type: Boolean, default: false }, // hidden by staff
  },
  { timestamps: true }
);
goldNewsSchema.index({ publishedAt: -1 });

module.exports = mongoose.model('GoldNews', goldNewsSchema);
