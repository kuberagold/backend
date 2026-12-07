// Small checks shared by the content controllers (FAQs, reviews)
const mongoose = require('mongoose');

const dbReady = () => mongoose.connection.readyState === 1;
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const bool = (v) => v === true || v === 'true';
const httpsUrl = (v) => {
  const u = str(v, 500);
  return u === '' || /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null;
};
const isId = (v) => typeof v === 'string' && mongoose.isValidObjectId(v);
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

module.exports = { dbReady, str, bool, httpsUrl, isId, fail };
