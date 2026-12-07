// Every uploaded file still in use, so the clean-up of abandoned uploads never removes one.
// Popup notices hold a file id; banners hold file addresses (/notices/file/<id>), one per device;
// the website's photo gallery (Settings) holds file addresses too.
const mongoose = require('mongoose');
const Notice = require('../models/Notice');
const Banner = require('../models/Banner');

const BANNER_FILE = /^\/notices\/file\/([a-f0-9]{24})$/;

const usedFileIds = async () => {
  if (mongoose.connection.readyState !== 1) return [];
  // Required here, not at the top: the settings controller loads this file, and Setting is only needed at call time
  const Setting = require('../models/Setting');
  const [notices, banners, settings] = await Promise.all([
    Notice.distinct('attachment.fileId'),
    Banner.find({}, { imageUrl: 1, imageUrlTablet: 1, imageUrlMobile: 1 }).lean(),
    Setting.find({}, { gallery: 1 }).lean()
  ]);
  const urls = [
    ...banners.flatMap((x) => [x.imageUrl, x.imageUrlTablet, x.imageUrlMobile]),
    ...settings.flatMap((s) => (s.gallery || []).map((g) => g.url))
  ];
  return [...notices.filter(Boolean).map(String), ...urls.map((u) => String(u || '').match(BANNER_FILE)?.[1]).filter(Boolean)];
};

module.exports = { usedFileIds, BANNER_FILE };
