const mongoose = require('mongoose');
const ApiKey = require('../models/ApiKey');
const { newKey, hashKey } = require('../middleware/apiKeyMiddleware');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const MAX_KEYS = 50;
const notFound = (res) => errorResponse(res, { statusCode: 404, message: 'API key not found' });

const listKeys = async (req, res, next) => {
  try {
    const keys = await ApiKey.find().sort({ createdAt: -1 }).populate('createdBy', 'name').lean();
    return successResponse(res, { message: 'API keys retrieved', data: keys });
  } catch (error) {
    return next(error);
  }
};

// POST { name } : the only time the full key is ever sent
const createKey = async (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 80) return errorResponse(res, { statusCode: 400, message: 'Please say who will use this key (up to 80 characters)' });
    if (await ApiKey.countDocuments() >= MAX_KEYS) return errorResponse(res, { statusCode: 400, message: 'Too many keys. Please delete unused ones first.' });
    const key = newKey();
    await ApiKey.create({ name, hash: hashKey(key), hint: key.slice(0, 9), createdBy: req.user._id });
    res.set('Cache-Control', 'no-store');
    return successResponse(res, { statusCode: 201, message: 'API key created', data: { name, key } });
  } catch (error) {
    return next(error);
  }
};

// PUT /:id { isActive }
const setKeyActive = async (req, res, next) => {
  try {
    if (typeof req.body?.isActive !== 'boolean') return errorResponse(res, { statusCode: 400, message: 'Please send isActive as true or false' });
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const key = await ApiKey.findByIdAndUpdate(req.params.id, { $set: { isActive: req.body.isActive } }, { new: true });
    if (!key) return notFound(res);
    return successResponse(res, { message: `API key for ${key.name} is ${key.isActive ? 'on' : 'off'}.` });
  } catch (error) {
    return next(error);
  }
};

const deleteKey = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const key = await ApiKey.findByIdAndDelete(req.params.id);
    if (!key) return notFound(res);
    return successResponse(res, { message: `API key for ${key.name} deleted.` });
  } catch (error) {
    return next(error);
  }
};

module.exports = { listKeys, createKey, setKeyActive, deleteKey };
