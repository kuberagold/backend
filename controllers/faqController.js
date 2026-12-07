const Faq = require('../models/Faq');
const Setting = require('../models/Setting');
const DEFAULT_FAQS = require('../seeds/defaultFaqs');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { requestRebuild } = require('../utils/rebuildSite');
const { dbReady, str, bool, isId, fail } = require('../utils/contentHelpers');

const SORT = { displayOrder: 1, createdAt: 1 };

// The first time FAQs are read, load the site's original questions. Done once (flag in Settings),
// so deleting every FAQ later doesn't bring them back.
const seedOnce = async () => {
  const settings = await Setting.findOne({}, { faqsSeeded: 1 }).lean();
  if (settings?.faqsSeeded) return;
  if ((await Faq.estimatedDocumentCount()) === 0) await Faq.insertMany(DEFAULT_FAQS);
  await Setting.updateOne({}, { $set: { faqsSeeded: true } }, { upsert: true });
};

const pickFaq = (body = {}, partial = false) => {
  const out = {};
  [['question', 300], ['answer', 3000], ['questionNe', 300], ['answerNe', 3000]].forEach(([k, max]) => {
    if (body[k] !== undefined) out[k] = str(body[k], max);
  });
  ['showOnHome', 'isActive'].forEach((k) => { if (body[k] !== undefined) out[k] = bool(body[k]); });
  if (body.displayOrder !== undefined) out.displayOrder = Math.max(0, Math.min(100000, Number(body.displayOrder) || 0));
  if (!partial || out.question !== undefined) { if (!out.question) throw fail('Please enter the question.'); }
  if (!partial || out.answer !== undefined) { if (!out.answer) throw fail('Please enter the answer.'); }
  return out;
};

// Public: active FAQs in order
const getPublicFaqs = async (req, res, next) => {
  try {
    if (!dbReady()) return successResponse(res, { message: 'FAQs', data: DEFAULT_FAQS.filter((f) => f.isActive) });
    await seedOnce();
    const data = await Faq.find({ isActive: true }).sort(SORT).lean();
    res.set('Cache-Control', 'public, max-age=60');
    return successResponse(res, { message: 'FAQs', data });
  } catch (error) { next(error); }
};

const getAllFaqs = async (req, res, next) => {
  try {
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'Database unavailable' });
    await seedOnce();
    return successResponse(res, { message: 'All FAQs', data: await Faq.find().sort(SORT).lean() });
  } catch (error) { next(error); }
};

const createFaq = async (req, res, next) => {
  try {
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'Database unavailable' });
    const data = pickFaq(req.body);
    if (data.displayOrder === undefined) {
      const last = await Faq.findOne().sort({ displayOrder: -1 }).lean();
      data.displayOrder = (last?.displayOrder || 0) + 10;
    }
    const faq = await Faq.create(data);
    await requestRebuild();
    return successResponse(res, { statusCode: 201, message: 'FAQ added', data: faq });
  } catch (error) { next(error); }
};

const updateFaq = async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'FAQ not found' });
    const faq = await Faq.findByIdAndUpdate(req.params.id, { $set: pickFaq(req.body, true) }, { new: true, runValidators: true });
    if (!faq) return errorResponse(res, { statusCode: 404, message: 'FAQ not found' });
    await requestRebuild();
    return successResponse(res, { message: 'FAQ updated', data: faq });
  } catch (error) { next(error); }
};

const deleteFaq = async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'FAQ not found' });
    const faq = await Faq.findByIdAndDelete(req.params.id);
    if (!faq) return errorResponse(res, { statusCode: 404, message: 'FAQ not found' });
    await requestRebuild();
    return successResponse(res, { message: 'FAQ deleted', data: { id: req.params.id } });
  } catch (error) { next(error); }
};

// Body: { ids: [...] } in the new order
const reorderFaqs = async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(isId).slice(0, 500) : [];
    if (!ids.length) return errorResponse(res, { statusCode: 400, message: 'No FAQs to reorder' });
    await Faq.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { displayOrder: (i + 1) * 10 } } } })));
    await requestRebuild();
    return successResponse(res, { message: 'Order saved', data: await Faq.find().sort(SORT).lean() });
  } catch (error) { next(error); }
};

module.exports = { getPublicFaqs, getAllFaqs, createFaq, updateFaq, deleteFaq, reorderFaqs };
