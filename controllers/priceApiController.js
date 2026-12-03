const mongoose = require('mongoose');
const GoldRate = require('../models/GoldRate');
const { CONVERSIONS, NEPAL_TIMEZONE } = require('../config/constants');
const { errorResponse } = require('../utils/apiResponse');

const TOLA = CONVERSIONS.tolaToGrams;
const nepalDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: NEPAL_TIMEZONE }).format(d);

// Per-tola prices as published in the CMS
const tolaPrices = (doc) => {
  const gold = doc?.rates?.find((r) => r.carat === '24K');
  return {
    gold: gold?.sellRatePerTola || Math.round((gold?.sellRatePerGram || 0) * TOLA) || null,
    silver: doc?.silverRatePerTola || Math.round((doc?.silverRatePerGram || 0) * TOLA) || null,
    gold10: gold?.sellRatePer10Gram,
    silver10: doc?.silverRatePer10Gram,
  };
};

const metal = (name, purity, tola, before, ten) => (tola ? {
  name,
  purity,
  perTola: tola,
  // The federation's own 10 gram price when saved, otherwise worked out from the tola price
  per10Gram: ten || Math.round((tola / TOLA) * 10),
  perGram: Math.round((tola / TOLA) * 100) / 100,
  // Compared with the last rate of an earlier day; null when there is none
  changePerTola: before ? tola - before : null,
  changePercent: before ? Math.round(((tola - before) / before) * 10000) / 100 : null,
} : null);

// GET /gold-rates/price : read-only, needs an API key. The gold and silver prices now on the website.
const getPrice = async (req, res, next) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    if (mongoose.connection.readyState !== 1) return errorResponse(res, { statusCode: 503, message: 'Prices are temporarily unavailable.' });

    const doc = await GoldRate.findOne({ isCurrent: true }).sort({ rateDate: -1 }).lean()
      || await GoldRate.findOne().sort({ rateDate: -1 }).lean();
    if (!doc) return errorResponse(res, { statusCode: 404, message: 'No prices published yet.' });

    const date = nepalDay(doc.rateDate);
    const previous = await GoldRate.findOne({ rateDate: mongoose.trusted({ $lt: new Date(`${date}T00:00:00+05:45`) }) })
      .sort({ rateDate: -1 }).lean();
    const now = tolaPrices(doc);
    const before = tolaPrices(previous);
    return res.json({
      success: true,
      currency: 'NPR',
      date,
      updatedAt: doc.updatedAt || doc.rateDate,
      gold: metal('Fine Gold (Chhapawal)', '24K', now.gold, before.gold, now.gold10),
      silver: metal('Fine Silver', '999', now.silver, before.silver, now.silver10),
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = { getPrice };
