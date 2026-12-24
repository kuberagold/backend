const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const memoryStore = require('../utils/memoryStore');
const { successResponse } = require('../utils/apiResponse');
const { getBranches } = require('./branchController');
const { requestRebuild } = require('../utils/rebuildSite');
const { BANNER_FILE } = require('../utils/usedFiles');

// Fields the SuperAdmin settings form may change (anything else in the body is ignored)
const EDITABLE = [
  'siteName', 'officialSlogan', 'tagLine', 'aboutShort',
  'contactEmail', 'contactPhone', 'contactMobile', 'whatsapp', 'address', 'businessHours',
  'logoUrl', 'defaultCurrency', 'paymentMethods',
  'marqueeNotice', 'disclaimer'
];
const SOCIAL = ['facebook', 'instagram', 'tiktok', 'youtube', 'x', 'linkedin'];
const BUSINESS_TEXT = { legalName: 150, panNumber: 30, registrationNumber: 60, areasServed: 300 };
const BUSINESS_URL = ['googleBusinessUrl', 'googleReviewUrl'];
const GALLERY_KINDS = ['shop', 'counter', 'xrf', 'team', 'events', 'certificates', 'other'];
const GALLERY_MAX = 60;
const HTTPS = /^https:\/\/[^\s"'<>]+$/i;
const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

// Photos must be files uploaded to this site (/notices/file/<id>) or https links
const pickGallery = (list) => {
  if (!Array.isArray(list)) throw badRequest('Photos must be a list.');
  if (list.length > GALLERY_MAX) throw badRequest(`Up to ${GALLERY_MAX} photos.`);
  return list.map((p) => {
    const url = String(p?.url || '').trim();
    if (!BANNER_FILE.test(url) && !HTTPS.test(url)) throw badRequest('Each photo must be an uploaded image.');
    return {
      url: url.slice(0, 500),
      caption: String(p.caption || '').trim().slice(0, 200),
      captionNe: String(p.captionNe || '').trim().slice(0, 200),
      alt: String(p.alt || '').trim().slice(0, 150),
      altNe: String(p.altNe || '').trim().slice(0, 150),
      kind: GALLERY_KINDS.includes(p.kind) ? p.kind : 'shop'
    };
  });
};

const pickBusiness = (b, out) => {
  if (!b || typeof b !== 'object') return;
  Object.entries(BUSINESS_TEXT).forEach(([k, max]) => {
    if (b[k] !== undefined) out[`business.${k}`] = String(b[k]).trim().slice(0, max);
  });
  BUSINESS_URL.forEach((k) => {
    if (b[k] === undefined) return;
    const u = String(b[k]).trim();
    if (u && !HTTPS.test(u)) throw badRequest('Google links must start with https://');
    out[`business.${k}`] = u.slice(0, 500);
  });
  if (b.establishedYear !== undefined) {
    const y = b.establishedYear === '' || b.establishedYear === null ? null : Number(b.establishedYear);
    if (y !== null && (!Number.isInteger(y) || y < 1900 || y > new Date().getFullYear())) throw badRequest('Enter the year the business started, e.g. 2023.');
    out['business.establishedYear'] = y;
  }
};

const pickSettings = (body = {}) => {
  const out = {};
  EDITABLE.forEach((k) => {
    if (body[k] === undefined) return;
    out[k] = String(body[k]).trim();
  });
  if (body.socialLinks && typeof body.socialLinks === 'object') {
    SOCIAL.forEach((k) => {
      if (body.socialLinks[k] === undefined) return;
      const u = String(body.socialLinks[k]).trim();
      // Rendered as clickable links: allow only http(s) (or empty to hide)
      out[`socialLinks.${k}`] = u === '' || /^https?:\/\//i.test(u) ? u.slice(0, 500) : '';
    });
  }
  pickBusiness(body.business, out);
  if (body.gallery !== undefined) out.gallery = pickGallery(body.gallery);
  if (out.logoUrl !== undefined && out.logoUrl !== '' && !/^https?:\/\//i.test(out.logoUrl) && !/^\/(?!\/)/.test(out.logoUrl)) {
    delete out.logoUrl;
  }
  Object.keys(out).forEach((k) => {
    if (typeof out[k] === 'string') out[k] = out[k].slice(0, 2000);
  });
  return out;
};

const loadSettings = async () => {
  if (mongoose.connection.readyState === 1) {
    let settings = await Setting.findOne();
    if (!settings) settings = await Setting.create({});
    return settings;
  }
  return memoryStore.settings;
};

const getPublicSettings = async (req, res, next) => {
  try {
    return successResponse(res, { message: 'Site configuration retrieved', data: await loadSettings() });
  } catch (error) {
    next(error);
  }
};

const updateSettings = async (req, res, next) => {
  try {
    const changes = pickSettings(req.body);
    if (mongoose.connection.readyState === 1) {
      const current = await loadSettings();
      const settings = await Setting.findByIdAndUpdate(current._id, { $set: changes }, { new: true, runValidators: true });
      await requestRebuild();
      return successResponse(res, { message: 'Site settings updated', data: settings });
    }
    Object.entries(changes).forEach(([k, v]) => {
      if (k.startsWith('socialLinks.') || k.startsWith('business.')) {
        const [group, field] = k.split('.');
        memoryStore.settings[group] = { ...(memoryStore.settings[group] || {}), [field]: v };
      } else {
        memoryStore.settings[k] = v;
      }
    });
    return successResponse(res, { message: 'Site settings updated', data: memoryStore.settings });
  } catch (error) {
    next(error);
  }
};

// Admin > Gallery: saves only the photo list, so admins can manage photos without the other settings
const updateGallery = async (req, res, next) => {
  try {
    const gallery = pickGallery(req.body?.gallery);
    if (mongoose.connection.readyState === 1) {
      const current = await loadSettings();
      const settings = await Setting.findByIdAndUpdate(current._id, { $set: { gallery } }, { new: true, runValidators: true });
      await requestRebuild();
      return successResponse(res, { message: 'Gallery saved', data: { gallery: settings.gallery } });
    }
    memoryStore.settings.gallery = gallery;
    return successResponse(res, { message: 'Gallery saved', data: { gallery } });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getPublicSettings,
  updateSettings,
  updateGallery,
  getBranches, // kept so the older /api/settings/branches URL still works
  loadSettings
};
