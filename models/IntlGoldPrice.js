const mongoose = require('mongoose');

// Daily international gold price (USD per troy ounce), one document per trading day.
// Filled from the market feed so the chart still works when the feed is unreachable.
// An admin can also enter a day's price by hand (manual: true); that figure then wins over the
// feed for that day, and the feed never overwrites it.
const intlGoldPriceSchema = new mongoose.Schema(
  {
    day: { type: String, required: true, unique: true }, // YYYY-MM-DD (UTC)
    date: { type: Date, required: true },
    usdPerOz: { type: Number, required: true },
    source: { type: String, default: '' },
    // The feed's own figure, kept while an admin's price replaces it, so it can be restored
    feedPrice: Number,
    feedSource: String,
    manual: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('IntlGoldPrice', intlGoldPriceSchema);
