const mongoose = require('mongoose');

// Questions and answers on the FAQ page (and the ones picked for the home page).
// The FAQ structured data Google reads is built from the same entries, so they always match.
const faqSchema = new mongoose.Schema(
  {
    question: { type: String, required: true, trim: true, maxlength: 300 },
    answer: { type: String, required: true, trim: true, maxlength: 3000 },
    // Nepali version; blank = the English text is shown in Nepali mode too
    questionNe: { type: String, default: '', trim: true, maxlength: 300 },
    answerNe: { type: String, default: '', trim: true, maxlength: 3000 },
    showOnHome: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 }
  },
  { timestamps: true }
);

faqSchema.index({ displayOrder: 1, createdAt: 1 });

module.exports = mongoose.model('Faq', faqSchema);
