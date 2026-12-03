const mongoose = require('mongoose');
const GoldNews = require('../models/GoldNews');
const news = require('../utils/goldNews');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const adminState = async () => {
  const s = await news.getState();
  const items = await GoldNews.find().sort({ publishedAt: -1 }).limit(30).select('title link publishedAt hidden').lean();
  return { enabled: s.enabled, last: s.log?.[0] || null, items };
};

// GET /gold-news : headlines for the website (empty while switched off)
const getNews = async (req, res, next) => {
  try {
    let data = [];
    if (mongoose.connection.readyState === 1 && (await news.getState()).enabled) {
      await news.refreshIfDue();
      data = await GoldNews.find({ hidden: false }).sort({ publishedAt: -1 }).limit(10).select('title link publishedAt').lean();
    }
    return successResponse(res, { message: 'Gold news', data });
  } catch (error) {
    return next(error);
  }
};

// GET /gold-news/admin
const getNewsAdmin = async (req, res, next) => {
  try {
    await news.getState();
    await news.refreshIfDue();
    return successResponse(res, { message: 'Gold news', data: await adminState() });
  } catch (error) {
    return next(error);
  }
};

// PUT /gold-news/admin/switch { enabled }
const setNewsSwitch = async (req, res, next) => {
  try {
    if (typeof req.body?.enabled !== 'boolean') return errorResponse(res, { statusCode: 400, message: 'Please send enabled as true or false' });
    await news.setEnabled(req.body.enabled, req.user._id);
    return successResponse(res, { message: `Gold news is ${req.body.enabled ? 'on' : 'off'}.`, data: await adminState() });
  } catch (error) {
    return next(error);
  }
};

// PUT /gold-news/admin/:id { hidden }
const setNewsHidden = async (req, res, next) => {
  try {
    if (typeof req.body?.hidden !== 'boolean') return errorResponse(res, { statusCode: 400, message: 'Please send hidden as true or false' });
    const item = mongoose.isValidObjectId(req.params.id)
      && await GoldNews.findByIdAndUpdate(req.params.id, { $set: { hidden: req.body.hidden } });
    if (!item) return errorResponse(res, { statusCode: 404, message: 'Headline not found' });
    return successResponse(res, { message: 'Saved', data: await adminState() });
  } catch (error) {
    return next(error);
  }
};

module.exports = { getNews, getNewsAdmin, setNewsSwitch, setNewsHidden };
