const Review = require('../models/Review');
const { SOURCES } = require('../models/Review');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { requestRebuild } = require('../utils/rebuildSite');
const { dbReady, str, bool, httpsUrl, isId, fail } = require('../utils/contentHelpers');

const SORT = { displayOrder: 1, reviewDate: -1, createdAt: -1 };

const pickReview = (body = {}, partial = false) => {
  const out = {};
  [['name', 80], ['place', 80], ['text', 1500], ['textNe', 1500]].forEach(([k, max]) => {
    if (body[k] !== undefined) out[k] = str(body[k], max);
  });
  if (body.rating !== undefined) {
    const r = Number(body.rating);
    if (!Number.isInteger(r) || r < 1 || r > 5) throw fail('Rating must be 1 to 5 stars.');
    out.rating = r;
  }
  if (body.source !== undefined) {
    if (!SOURCES.includes(body.source)) throw fail('Unknown review source.');
    out.source = body.source;
  }
  if (body.sourceUrl !== undefined) {
    const u = httpsUrl(body.sourceUrl);
    if (u === null) throw fail('The review link must start with https://');
    out.sourceUrl = u;
  }
  if (body.reviewDate !== undefined) {
    if (body.reviewDate === '' || body.reviewDate === null) out.reviewDate = null;
    else {
      const d = new Date(body.reviewDate);
      if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 86400000) throw fail('Please enter a valid review date (not in the future).');
      out.reviewDate = d;
    }
  }
  if (body.isPublished !== undefined) out.isPublished = bool(body.isPublished);
  if (body.displayOrder !== undefined) out.displayOrder = Math.max(0, Math.min(100000, Number(body.displayOrder) || 0));
  if (!partial || out.name !== undefined) { if (!out.name) throw fail('Please enter the customer’s name.'); }
  if (!partial || out.text !== undefined) { if (!out.text) throw fail('Please enter the review text.'); }
  if (!partial && out.rating === undefined) throw fail('Please choose a star rating.');
  return out;
};

const getPublicReviews = async (req, res, next) => {
  try {
    if (!dbReady()) return successResponse(res, { message: 'Reviews', data: [] });
    res.set('Cache-Control', 'public, max-age=60');
    return successResponse(res, { message: 'Reviews', data: await Review.find({ isPublished: true }).sort(SORT).limit(100).lean() });
  } catch (error) { next(error); }
};

const getAllReviews = async (req, res, next) => {
  try {
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'Database unavailable' });
    return successResponse(res, { message: 'All reviews', data: await Review.find().sort(SORT).lean() });
  } catch (error) { next(error); }
};

const createReview = async (req, res, next) => {
  try {
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'Database unavailable' });
    const review = await Review.create(pickReview(req.body));
    await requestRebuild();
    return successResponse(res, { statusCode: 201, message: 'Review added', data: review });
  } catch (error) { next(error); }
};

const updateReview = async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'Review not found' });
    const review = await Review.findByIdAndUpdate(req.params.id, { $set: pickReview(req.body, true) }, { new: true, runValidators: true });
    if (!review) return errorResponse(res, { statusCode: 404, message: 'Review not found' });
    await requestRebuild();
    return successResponse(res, { message: 'Review updated', data: review });
  } catch (error) { next(error); }
};

const deleteReview = async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'Review not found' });
    const review = await Review.findByIdAndDelete(req.params.id);
    if (!review) return errorResponse(res, { statusCode: 404, message: 'Review not found' });
    await requestRebuild();
    return successResponse(res, { message: 'Review deleted', data: { id: req.params.id } });
  } catch (error) { next(error); }
};

module.exports = { getPublicReviews, getAllReviews, createReview, updateReview, deleteReview };
