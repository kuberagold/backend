const crypto = require('crypto');
const mongoose = require('mongoose');
const ApiKey = require('../models/ApiKey');
const { errorResponse } = require('../utils/apiResponse');

const KEY_RE = /^kg_[a-f0-9]{64}$/;
const newKey = () => `kg_${crypto.randomBytes(32).toString('hex')}`;
const hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');

// Lets a request through only with a valid, active key in the X-API-Key header.
// (Header only: a key in the address would end up in logs and browser history.)
const requireApiKey = async (req, res, next) => {
  try {
    if (mongoose.connection.readyState !== 1) return errorResponse(res, { statusCode: 503, message: 'Service temporarily unavailable.' });
    const key = req.get('X-API-Key') || '';
    const found = KEY_RE.test(key) && await ApiKey.findOneAndUpdate(
      { hash: hashKey(key), isActive: true },
      { $set: { lastUsedAt: new Date() }, $inc: { uses: 1 } },
      { timestamps: false }
    );
    if (!found) return errorResponse(res, { statusCode: 401, message: 'A valid API key is required in the X-API-Key header.' });
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = { requireApiKey, newKey, hashKey };
