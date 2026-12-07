const mongoose = require('mongoose');
const BlockedEntry = require('../models/BlockedEntry');
const { KINDS, normalize } = require('../utils/blocklist');
const { clientIp } = require('../utils/visitorInfo');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const dbReady = () => mongoose.connection.readyState === 1;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// GET /api/blocklist?kind=
const listBlocked = async (req, res, next) => {
  try {
    if (!dbReady()) return successResponse(res, { message: 'Block list', data: [] });
    const filter = {};
    if (KINDS.includes(req.query.kind)) filter.kind = req.query.kind;
    const list = await BlockedEntry.find(filter).sort({ createdAt: -1 }).limit(500).populate('createdBy', 'name').lean();
    return successResponse(res, { message: 'Block list', data: list });
  } catch (error) {
    next(error);
  }
};

// POST /api/blocklist { kind, value, reason?, days?, inquiry?, label? }  days = 0 / empty: until removed
const addBlocked = async (req, res, next) => {
  try {
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'Database not connected' });
    const kind = req.body.kind;
    if (!KINDS.includes(kind)) return errorResponse(res, { statusCode: 400, message: 'Choose what to block: ip, phone, email or device' });
    const value = normalize(kind, req.body.value);
    if (!value || (kind === 'phone' && value.length < 7)) return errorResponse(res, { statusCode: 400, message: 'Please enter a valid value to block' });
    if (kind === 'ip' && value === normalize('ip', clientIp(req))) {
      return errorResponse(res, { statusCode: 400, message: 'That is your own network address; blocking it could block your office.' });
    }
    const days = Number(req.body.days) || 0;
    if (days < 0 || days > 3650) return errorResponse(res, { statusCode: 400, message: 'Days must be between 0 and 3650' });
    const inquiry = mongoose.isValidObjectId(req.body.inquiry) ? req.body.inquiry : undefined;

    const doc = await BlockedEntry.findOneAndUpdate(
      { kind, value },
      {
        $set: {
          reason: str(req.body.reason, 300),
          label: str(req.body.label, 120),
          inquiry,
          createdBy: req.user?._id,
          expiresAt: days ? new Date(Date.now() + days * 24 * 3600 * 1000) : null,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).populate('createdBy', 'name');
    return successResponse(res, { statusCode: 201, message: 'Blocked', data: doc });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/blocklist/:id
const removeBlocked = async (req, res, next) => {
  try {
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'Database not connected' });
    if (!mongoose.isValidObjectId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'Not found' });
    const doc = await BlockedEntry.findByIdAndDelete(req.params.id);
    if (!doc) return errorResponse(res, { statusCode: 404, message: 'Not found' });
    return successResponse(res, { message: 'Unblocked', data: { _id: doc._id } });
  } catch (error) {
    next(error);
  }
};

module.exports = { listBlocked, addBlocked, removeBlocked };
