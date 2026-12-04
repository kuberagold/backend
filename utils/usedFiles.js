// Every uploaded file still in use, so the clean-up of abandoned uploads never removes one.
// Popup notices hold a file id; banners hold file addresses (/notices/file/<id>), one per device.
const mongoose = require('mongoose');
const Notice = require('../models/Notice');
const Banner = require('../models/Banner');

const BANNER_FILE = /^\/notices\/file\/([a-f0-9]{24})$/;

const usedFileIds = async () => {
  if (mongoose.connection.readyState !== 1) return [];
  const [notices, banners] = await Promise.all([Notice.distinct('attachment.fileId'), Banner.find({}, { imageUrl: 1, imageUrlTablet: 1, imageUrlMobile: 1 }).lean()]);
  return [...notices.filter(Boolean).map(String), ...banners.flatMap((x) => [x.imageUrl, x.imageUrlTablet, x.imageUrlMobile]).map((u) => String(u || '').match(BANNER_FILE)?.[1]).filter(Boolean)];
};

module.exports = { usedFileIds, BANNER_FILE };
