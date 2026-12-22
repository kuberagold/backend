const mongoose = require('mongoose');
const Banner = require('../models/Banner');
const memoryStore = require('../utils/memoryStore');
const { requestRebuild } = require('../utils/rebuildSite');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { saveFile, deleteOrphans, sniff } = require('../utils/noticeFiles');
const { usedFileIds } = require('../utils/usedFiles');

// Formats every browser shows; HEIC and TIFF only work in Safari, so they are refused here
const BANNER_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];

// Staff: upload a banner image. Returns its address for the banner's imageUrl.
const uploadBannerImage = async (req, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return errorResponse(res, { statusCode: 400, message: 'No file received.' });
    if (!BANNER_TYPES.includes(sniff(req.body)?.mime)) {
      return errorResponse(res, { statusCode: 415, message: 'Please upload a JPG, PNG, WebP, AVIF or GIF image.' });
    }
    const name = decodeURIComponent(String(req.get('X-File-Name') || 'banner')).slice(0, 200);
    const saved = await saveFile(req.body, name);
    if (saved.error) return errorResponse(res, { statusCode: 415, message: saved.error });
    usedFileIds().then(deleteOrphans).catch(() => {});
    return successResponse(res, { statusCode: 201, message: 'Image uploaded', data: { imageUrl: `/notices/file/${saved.fileId}`, size: saved.size } });
  } catch (error) {
    next(error);
  }
};

const getPublicBanners = async (req, res, next) => {
  try {
    if (mongoose.connection.readyState === 1) {
      const banners = (await Banner.find({ isActive: true }).sort({ order: 1, createdAt: -1 })).filter((b) => liveNow(b));
      return successResponse(res, { message: 'Active banners retrieved', data: banners });
    } else {
      const banners = memoryStore.banners.filter((b) => liveNow(b));
      return successResponse(res, { message: 'Active banners retrieved', data: banners });
    }
  } catch (error) {
    next(error);
  }
};

const getAllBannersAdmin = async (req, res, next) => {
  try {
    if (mongoose.connection.readyState === 1) {
      const banners = await Banner.find().sort({ order: 1, createdAt: -1 });
      return successResponse(res, { message: 'All banners retrieved', data: banners });
    } else {
      return successResponse(res, { message: 'All banners retrieved', data: memoryStore.banners });
    }
  } catch (error) {
    next(error);
  }
};

const createBanner = async (req, res, next) => {
  try {
    if (typeof req.body.title !== 'string' || !req.body.title.trim() || !safeUrl(req.body.imageUrl)) {
      return errorResponse(res, { statusCode: 400, message: 'Title and a valid image URL (starting with / or http(s)://) are required' });
    }
    if (req.body.ctaLink && !safeUrl(req.body.ctaLink)) {
      return errorResponse(res, { statusCode: 400, message: 'Button link must start with / or http(s)://' });
    }
    const { title, subtitle, badgeText, imageUrl, ctaText, ctaLink, imageStyle = 'dimmed', highlight = '', caption = '', ...extra } = pickBannerChanges(req.body);
    // Optional device images and layout (order and isActive are handled below)
    const { order: _o, isActive: _a, ...optional } = extra;
    const order = Number(req.body.order) || 0;
    const isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : undefined;

    if (mongoose.connection.readyState === 1) {
      const banner = await Banner.create({
        title, subtitle, badgeText, imageUrl, imageStyle, highlight, caption, ...optional,
        ctaText: ctaText || 'Check Live Rates',
        ctaLink: ctaLink || '/live-rates',
        order: order || 0,
        isActive: isActive !== undefined ? isActive : true,
        createdBy: req.user?._id
      });
      await requestRebuild();
      return successResponse(res, { statusCode: 201, message: 'Banner created successfully', data: banner });
    } else {
      const banner = {
        _id: String(Date.now()),
        title, subtitle, badgeText, imageUrl, imageStyle, highlight, caption, ...optional,
        ctaText: ctaText || 'Check Live Rates',
        ctaLink: ctaLink || '/live-rates',
        order: order || 0,
        isActive: isActive !== undefined ? isActive : true
      };
      memoryStore.banners.push(banner);
      return successResponse(res, { statusCode: 201, message: 'Banner created successfully', data: banner });
    }
  } catch (error) {
    next(error);
  }
};

const LAYOUT_CHOICES = {
  imageFocus: ['', 'left', 'center', 'right'],
  textPosition: ['', 'center', 'right'],
  motion: ['', 'ribbon', 'margin', 'halo', 'summit', 'scan', 'vault'],
  textVertical: ['', 'top', 'bottom'],
  buttons: ['', 'own', 'none'],
  overlay: ['', 'none', 'light', 'strong'],
  titleColor: ['', 'gold', 'goldLight', 'cream', 'navy'],
  bodyColor: ['', 'white', 'gold', 'cream', 'navy'],
  titleSize: ['', 'sm', 'lg'],
  imageFlip: ['', 'x', 'y', 'xy'],
  titleFont: ['', 'serif'],
  titleWeight: ['', 'bold', 'medium'],
  titleItalic: ['', 'italic'],
  titleCase: ['', 'upper', 'capitalize', 'none'],
  titleSpacing: ['', 'normal', 'wide'],
  bodySize: ['', 'sm', 'lg'],
  textShadow: ['', 'soft', 'strong'],
  textBox: ['', 'dark', 'glass'],
  buttonStyle: ['', 'pill'],
  titleLine: ['', 'gold'],
  showSlogan: ['', 'hide'],
};

// Picture adjustments: [min, max, name]; null = standard
const IMAGE_NUMBERS = {
  imgBrightness: [50, 150, 'Brightness'],
  imgContrast: [50, 150, 'Contrast'],
  imgSaturate: [0, 200, 'Colour strength'],
  imgWarmth: [0, 100, 'Warm tone'],
  imgBlur: [0, 10, 'Blur'],
};

const DEVICES = ['desktop', 'tablet', 'phone'];
// { desktop: {x, y} | null, tablet: ..., phone: ... }, x and y from 0 to 100
const pickTextPos = (v, field = 'textPos', name = 'Text position') => {
  if (v === null) return { desktop: null, tablet: null, phone: null };
  if (typeof v !== 'object' || Array.isArray(v)) throw bad(`${field} must be an object`);
  return Object.fromEntries(DEVICES.map((d) => {
    const p = v[d];
    if (p == null) return [d, null];
    const [x, y] = [p.x, p.y].map((n) => (typeof n === 'number' ? n : NaN));
    if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 100)) throw bad(`${name} for ${d} must be two numbers from 0 to 100`);
    return [d, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }];
  }));
};

// { desktop: {zoom, x, y} | null, ... }: zoom 100 to 300, x and y 0 to 100
const pickCrop = (v) => {
  if (v === null) return { desktop: null, tablet: null, phone: null };
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('imageCrop must be an object');
  return Object.fromEntries(DEVICES.map((d) => {
    const p = v[d];
    if (p == null) return [d, null];
    const [zoom, x, y] = [p.zoom, p.x, p.y].map((n) => (typeof n === 'number' ? n : NaN));
    if (!(Number.isFinite(zoom) && zoom >= 100 && zoom <= 300) || ![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 100)) {
      throw bad(`Crop for ${d}: zoom must be 100 to 300, and the position two numbers from 0 to 100`);
    }
    return [d, { zoom: Math.round(zoom), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }];
  }));
};

// { desktop: whole number min..max | null, ... }
const pickPerDevice = (v, min, max, name, field) => {
  if (v === null) return { desktop: null, tablet: null, phone: null };
  if (typeof v !== 'object' || Array.isArray(v)) throw bad(`${field} must be an object`);
  return Object.fromEntries(DEVICES.map((d) => [d, v[d] == null ? null : numberOrNull(typeof v[d] === 'number' ? v[d] : NaN, min, max, `${name} for ${d}`)]));
};
const pickTextScale = (v) => pickPerDevice(v, 50, 200, 'Text size', 'textScale');

// { desktop: {w: 25..100, h: 10..100} | null, ... }
const pickTextFrame = (v) => {
  if (v === null) return { desktop: null, tablet: null, phone: null };
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('textFrame must be an object');
  return Object.fromEntries(DEVICES.map((d) => {
    const p = v[d];
    if (p == null) return [d, null];
    const [w, h] = [p.w, p.h].map((n) => (typeof n === 'number' ? n : NaN));
    if (!(Number.isFinite(w) && w >= 25 && w <= 100 && Number.isFinite(h) && h >= 10 && h <= 100)) {
      throw bad(`Text box for ${d}: width must be 25 to 100 and height 10 to 100 (percent)`);
    }
    return [d, { w: Math.round(w), h: Math.round(h) }];
  }));
};

// { title: 50..200 | null, ... } for the keys in Banner.ELEMENT_SIZE_KEYS; null (whole) = all standard.
// Every key is returned, so a size set back to standard is cleared.
const pickElementSizes = (v) => {
  if (v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('elementSizes must be an object');
  const unknown = Object.keys(v).find((k) => !Banner.ELEMENT_SIZE_KEYS.includes(k));
  if (unknown) throw bad(`Unknown size: ${String(unknown).slice(0, 40)}`);
  const out = Object.fromEntries(Banner.ELEMENT_SIZE_KEYS.map((k) => [k, v[k] == null ? null : numberOrNull(typeof v[k] === 'number' ? v[k] : NaN, 50, 200, `Size of ${k}`)]));
  return Object.values(out).some((n) => n !== null) ? out : null;
};

// { desktop: ['contact', ...], tablet: [...], phone: [...] }: buttons hidden on that device
const pickHiddenButtons = (v) => {
  if (v === null) return { desktop: [], tablet: [], phone: [] };
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('hiddenButtons must be an object');
  return Object.fromEntries(DEVICES.map((d) => {
    const list = v[d] == null ? [] : v[d];
    if (!Array.isArray(list) || list.some((id) => !Banner.BUTTON_IDS.includes(id))) throw bad(`Hidden buttons for ${d} must be some of: ${Banner.BUTTON_IDS.join(', ')}`);
    return [d, [...new Set(list)]];
  }));
};

// { desktop: true/false, ... }
const pickStack = (v) => {
  if (v === null) return { desktop: false, tablet: false, phone: false };
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('buttonStack must be an object');
  return Object.fromEntries(DEVICES.map((d) => [d, v[d] === true]));
};
// { desktop: '' | 'behind', ... }
const pickSmallLayout = (v) => {
  if (v === null) return { desktop: '', tablet: '', phone: '' };
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('smallLayout must be an object');
  return Object.fromEntries(DEVICES.map((d) => {
    const x = v[d] == null ? '' : v[d];
    if (!['', 'behind'].includes(x)) throw bad(`Picture layout for ${d} must be empty or "behind"`);
    return [d, x];
  }));
};
// { sellGold: 'Words', ... }: up to 40 characters each; empty = standard
const pickButtonLabels = (v) => {
  if (v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('buttonLabels must be an object');
  const ids = Banner.BUTTON_IDS.filter((k) => k !== 'own');
  const unknown = Object.keys(v).find((k) => !ids.includes(k));
  if (unknown) throw bad(`Unknown button: ${String(unknown).slice(0, 40)}`);
  const out = Object.fromEntries(ids.map((k) => {
    if (v[k] != null && typeof v[k] !== 'string') throw bad(`Words for ${k} must be text`);
    return [k, String(v[k] || '').trim().slice(0, 40)];
  }));
  return Object.values(out).some(Boolean) ? out : null;
};

const bad = (message) => Object.assign(new Error(message), { statusCode: 400 });

// A whole number in range, or null for "standard"
const numberOrNull = (v, min, max, name) => {
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${name} must be a whole number from ${min} to ${max}`);
  return n;
};
const dateOrNull = (v, name) => {
  if (v === null || v === '') return null;
  const d = new Date(typeof v === 'string' || typeof v === 'number' ? v : NaN);
  if (Number.isNaN(d.getTime())) throw bad(`${name} is not a valid date`);
  return d;
};

// Shown now: active, and inside its schedule if it has one
const liveNow = (b, now = new Date()) =>
  b.isActive && (!b.startsAt || new Date(b.startsAt) <= now) && (!b.endsAt || new Date(b.endsAt) > now);

const BANNER_TEXT_FIELDS = { title: 200, subtitle: 500, badgeText: 80, ctaText: 80, highlight: 80, caption: 120 };

// Links and images must be site paths ("/...") or http(s) URLs: blocks javascript: and data: links
const safeUrl = (u) => typeof u === 'string' && u.length <= 1000 && (/^https?:\/\//i.test(u) || /^\/(?!\/)/.test(u));

const pickBannerChanges = (body = {}) => {
  const out = {};
  Object.entries(BANNER_TEXT_FIELDS).forEach(([k, max]) => {
    if (typeof body[k] === 'string') out[k] = body[k].trim().slice(0, max);
  });
  // Optional: an empty value means "not set"
  ['imageUrlTablet', 'imageUrlMobile'].forEach((k) => {
    if (body[k] === undefined) return;
    const u = String(body[k] || '').trim();
    if (u && !safeUrl(u)) throw Object.assign(new Error('Device images must start with / or http(s)://'), { statusCode: 400 });
    out[k] = u;
  });
  Object.entries(LAYOUT_CHOICES).forEach(([k, allowed]) => {
    if (body[k] === undefined) return;
    const v = body[k] ?? '';
    if (!allowed.includes(v)) throw Object.assign(new Error(`${k} must be one of: ${allowed.filter(Boolean).join(', ')} (or empty)`), { statusCode: 400 });
    out[k] = v;
  });
  ['imageUrl', 'ctaLink'].forEach((k) => {
    if (body[k] === undefined) return;
    if (!safeUrl(body[k])) throw Object.assign(new Error(`${k} must start with / or http(s)://`), { statusCode: 400 });
    out[k] = body[k];
  });
  if (body.imageStyle !== undefined) {
    if (!['dimmed', 'full', 'cutout'].includes(body.imageStyle)) throw Object.assign(new Error('imageStyle must be dimmed, full or cutout'), { statusCode: 400 });
    out.imageStyle = body.imageStyle;
  }
  if (body.imageOpacity !== undefined) out.imageOpacity = numberOrNull(body.imageOpacity, 10, 100, 'Image visibility');
  if (body.durationSec !== undefined) out.durationSec = numberOrNull(body.durationSec, 4, 30, 'Seconds on screen');
  if (body.startsAt !== undefined) out.startsAt = dateOrNull(body.startsAt, 'Start date');
  if (body.endsAt !== undefined) out.endsAt = dateOrNull(body.endsAt, 'End date');
  if (out.startsAt && out.endsAt && out.endsAt <= out.startsAt) throw bad('The end date must be after the start date');
  if (body.textPos !== undefined) out.textPos = pickTextPos(body.textPos);
  if (body.buttonPos !== undefined) out.buttonPos = pickTextPos(body.buttonPos, 'buttonPos', 'Button position');
  if (body.textFrame !== undefined) out.textFrame = pickTextFrame(body.textFrame);
  if (body.heroHeight !== undefined) out.heroHeight = pickPerDevice(body.heroHeight, 300, 1000, 'Slide height', 'heroHeight');
  if (body.textScale !== undefined) out.textScale = pickTextScale(body.textScale);
  if (body.imageCrop !== undefined) out.imageCrop = pickCrop(body.imageCrop);
  if (body.hiddenButtons !== undefined) out.hiddenButtons = pickHiddenButtons(body.hiddenButtons);
  if (body.buttonRows !== undefined) out.buttonRows = pickPerDevice(body.buttonRows, 1, 6, 'Button rows', 'buttonRows');
  if (body.buttonStack !== undefined) out.buttonStack = pickStack(body.buttonStack);
  if (body.smallLayout !== undefined) out.smallLayout = pickSmallLayout(body.smallLayout);
  if (body.buttonLabels !== undefined) out.buttonLabels = pickButtonLabels(body.buttonLabels);
  if (body.elementSizes !== undefined) out.elementSizes = pickElementSizes(body.elementSizes);
  Object.entries(IMAGE_NUMBERS).forEach(([k, [min, max, name]]) => {
    if (body[k] !== undefined) out[k] = numberOrNull(body[k], min, max, name);
  });
  if (body.order !== undefined) out.order = Number(body.order) || 0;
  if (body.isActive !== undefined) out.isActive = Boolean(body.isActive);
  return out;
};

const updateBanner = async (req, res, next) => {
  try {
    const changes = pickBannerChanges(req.body);
    if (mongoose.connection.readyState === 1) {
      if (!mongoose.isValidObjectId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'Banner not found' });
      const updated = await Banner.findByIdAndUpdate(req.params.id, changes, { new: true, runValidators: true });
      if (!updated) return errorResponse(res, { statusCode: 404, message: 'Banner not found' });
      await requestRebuild();
      return successResponse(res, { message: 'Banner updated', data: updated });
    } else {
      const banner = memoryStore.banners.find(b => b._id === req.params.id);
      if (!banner) return errorResponse(res, { statusCode: 404, message: 'Banner not found' });
      Object.assign(banner, changes);
      return successResponse(res, { message: 'Banner updated', data: banner });
    }
  } catch (error) {
    next(error);
  }
};

const deleteBanner = async (req, res, next) => {
  try {
    if (mongoose.connection.readyState === 1) {
      if (!mongoose.isValidObjectId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'Banner not found' });
      await Banner.findByIdAndDelete(req.params.id);
    } else {
      memoryStore.banners = memoryStore.banners.filter(b => b._id !== req.params.id);
    }
    await requestRebuild();
    return successResponse(res, { message: 'Banner deleted successfully' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getPublicBanners,
  getAllBannersAdmin,
  createBanner,
  updateBanner,
  uploadBannerImage,
  deleteBanner
};
