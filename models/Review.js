const mongoose = require('mongoose');

// Customer reviews shown on the website. Only real reviews, copied from where the customer
// posted them (Google, Facebook) or given in writing at the shop, with their permission.
const SOURCES = ['google', 'facebook', 'in-store', 'other'];

const reviewSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    place: { type: String, default: '', trim: true, maxlength: 80 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    text: { type: String, required: true, trim: true, maxlength: 1500 },
    textNe: { type: String, default: '', trim: true, maxlength: 1500 },
    source: { type: String, enum: SOURCES, default: 'google' },
    // Link to the original review, so visitors can check it
    sourceUrl: { type: String, default: '', trim: true, maxlength: 500 },
    reviewDate: { type: Date, default: null },
    isPublished: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 }
  },
  { timestamps: true }
);

reviewSchema.index({ displayOrder: 1, reviewDate: -1 });

module.exports = mongoose.model('Review', reviewSchema);
module.exports.SOURCES = SOURCES;
