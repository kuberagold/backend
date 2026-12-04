// Every uploaded file still in use, so the clean-up of abandoned uploads never removes one.
// Popup notices hold a file id; banners hold the file's address (/notices/file/<id>).
const mongoose = require('mongoose');
const Notice = require('../models/Notice');
const Banner = require('../models/Banner');

const BANNER_FILE = /^\/notices\/file\/([a-f0-9]{24})$/;

const usedFileIds = async () => {
  if (mongoose.connection.readyState !== 1) return [];
  const [notices, banners] = await Promise.all([Notice.distinct('attachment.fileId'), Banner.distinct('imageUrl')]);
  return [...notices.filter(Boolean).map(String), ...banners.map((u) => u.match(BANNER_FILE)?.[1]).filter(Boolean)];
};

module.exports = { usedFileIds, BANNER_FILE };
