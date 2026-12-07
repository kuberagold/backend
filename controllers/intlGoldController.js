const mongoose = require('mongoose');
const IntlGoldPrice = require('../models/IntlGoldPrice');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { requestRebuild } = require('../utils/rebuildSite');

// International gold price history (USD / troy ounce).
// The live spot price comes from gold-api.com (no key; its terms allow commercial use). It is asked
// for at most every 30 minutes and saved as that day's price, so each day ends with its last price.
// Earlier days are read from MongoDB; those before December 2026 are COMEX futures closes.
const FEED_URL = 'https://api.gold-api.com/price/XAU';
const SOURCE = 'Spot price (gold-api.com)';
const CACHE_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 6000;
const MAX_MOVE = 0.15; // a bigger jump from the last saved price is treated as a feed error

let cache = { at: 0, points: null };
let inflight = null;

const dayKey = (d) => d.toISOString().slice(0, 10);

// Turns the feed's answer into { day, date, usdPerOz }, or throws when it cannot be trusted
const readFeed = (json, last, now = new Date()) => {
  const price = Math.round(Number(json?.price) * 100) / 100;
  const date = new Date(json?.updatedAt);
  if (json?.symbol !== 'XAU' || json?.currency !== 'USD' || !(price > 0)) throw new Error('feed sent an unexpected answer');
  if (!(Math.abs(now - date) < 60 * 60 * 1000)) throw new Error('feed price is out of date');
  const recent = last && now - new Date(last.date) < 7 * 864e5;
  if (recent && Math.abs(price - last.usdPerOz) / last.usdPerOz > MAX_MOVE) throw new Error(`feed price ${price} is too far from ${last.usdPerOz}`);
  return { day: dayKey(date), date, usdPerOz: price };
};

const fetchFeed = async () => {
  const res = await fetch(FEED_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`feed HTTP ${res.status}`);
  return res.json();
};

const MANUAL_SOURCE = 'Entered by Kubera admin';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Days an admin priced by hand. Cached until an entry is added or removed.
// manualVersion goes up on every change, so a read that started before a change is not cached.
let manualCache = null;
let manualVersion = 0;
const invalidateManual = () => { manualCache = null; manualVersion += 1; };
const loadManual = async () => {
  if (mongoose.connection.readyState !== 1) return [];
  if (manualCache) return manualCache;
  const version = manualVersion;
  const since = new Date(Date.now() - 366 * 864e5);
  const rows = await IntlGoldPrice.find({ manual: true, date: mongoose.trusted({ $gte: since }) }).sort({ date: 1 }).lean();
  const list = rows.map((r) => ({ day: r.day, date: r.date, usdPerOz: r.usdPerOz }));
  if (version === manualVersion) manualCache = list;
  return list;
};

// Feed prices with the admin's manual prices laid over them (manual wins on the same day)
const withManual = async (points) => {
  const manual = await loadManual().catch(() => []);
  if (!manual.length) return points;
  const byDay = new Map(points.map((p) => [p.day, p]));
  manual.forEach((m) => byDay.set(m.day, m));
  return [...byDay.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
};

const saveToDb = async (points) => {
  if (mongoose.connection.readyState !== 1) return;
  // Never overwrite a day the admin priced by hand. The check is in the write itself, so a
  // manual price saved while this runs is safe: its day no longer matches, and the upsert's
  // insert then hits the unique day index and is skipped.
  try {
    await IntlGoldPrice.bulkWrite(
      points.map((p) => ({
        updateOne: {
          filter: { day: p.day, manual: mongoose.trusted({ $ne: true }) },
          update: { $set: { date: p.date, usdPerOz: p.usdPerOz, source: SOURCE } },
          upsert: true,
        },
      })),
      { ordered: false }
    );
  } catch (e) {
    const errs = e.writeErrors || [];
    if (!errs.length || errs.some((w) => (w.code ?? w.err?.code) !== 11000)) throw e; // only manual days collide
  }
};

const loadFromDb = async () => {
  if (mongoose.connection.readyState !== 1) return [];
  const since = new Date(Date.now() - 366 * 864e5);
  const rows = await IntlGoldPrice.find({ date: mongoose.trusted({ $gte: since }) }).sort({ date: 1 }).lean();
  return rows.map((r) => ({ day: r.day, date: r.date, usdPerOz: r.usdPerOz }));
};

const isWeekend = (d) => [0, 6].includes(d.getUTCDay()); // the market is closed, so there is no new price

const refresh = async () => {
  const saved = await loadFromDb();
  const now = new Date();
  if (isWeekend(now)) return { points: saved, live: true };
  // Another server instance may have just asked
  if (mongoose.connection.readyState === 1) {
    const today = await IntlGoldPrice.findOne({ day: dayKey(now), source: SOURCE }).select('updatedAt').lean();
    if (today && now - today.updatedAt < CACHE_MS) return { points: saved, live: true };
  }
  try {
    const point = readFeed(await fetchFeed(), saved[saved.length - 1], now);
    await saveToDb([point]).catch((e) => console.error('IntlGoldPrice save failed:', e.message));
    return { points: [...saved.filter((p) => p.day !== point.day), point], live: true };
  } catch (e) {
    console.error('International gold feed unavailable:', e.message);
    return { points: saved, live: false };
  }
};

const getPoints = async () => {
  if (cache.points && Date.now() - cache.at < CACHE_MS) return { points: cache.points, live: cache.live };
  if (!inflight) {
    inflight = refresh()
      .then((r) => {
        // After a failure, ask again in 5 minutes
        if (r.points.length) cache = { at: Date.now() - (r.live ? 0 : CACHE_MS - 5 * 60 * 1000), ...r };
        return r;
      })
      .finally(() => { inflight = null; });
  }
  return inflight;
};

const getInternationalHistory = async (req, res, next) => {
  try {
    const { points: feed, live } = await getPoints();
    const points = await withManual(feed);
    return successResponse(res, {
      message: points.length ? 'International gold prices retrieved' : 'International gold prices are unavailable right now',
      data: {
        unit: 'USD per troy ounce',
        source: SOURCE,
        live,
        chartData: points.map((p) => ({ date: p.date, usdPerOz: p.usdPerOz })),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ---- Admin: manual prices ----

const requireDb = (res) => {
  if (mongoose.connection.readyState === 1) return false;
  errorResponse(res, { statusCode: 503, message: 'The database is not connected, so manual prices cannot be saved right now.' });
  return true;
};

// GET /gold-rates/international/manual : the admin's manual entries (newest first) and the feed's latest price
const listManualPrices = async (req, res, next) => {
  try {
    if (requireDb(res)) return;
    const rows = await IntlGoldPrice.find({ manual: true }).sort({ date: -1 }).limit(100)
      .populate('updatedBy', 'name').lean();
    const { points, live } = await getPoints();
    const manualDays = new Set(rows.map((r) => r.day));
    const feedOnly = points.filter((p) => !manualDays.has(p.day));
    const latestFeed = feedOnly[feedOnly.length - 1] || null;
    return successResponse(res, {
      message: 'Manual international gold prices retrieved',
      data: {
        entries: rows.map((r) => ({ day: r.day, usdPerOz: r.usdPerOz, updatedAt: r.updatedAt, updatedBy: r.updatedBy?.name || null })),
        latestFeed: latestFeed ? { day: latestFeed.day, usdPerOz: latestFeed.usdPerOz, live } : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

// POST /gold-rates/international/manual { day: 'YYYY-MM-DD', usdPerOz }
const setManualPrice = async (req, res, next) => {
  try {
    if (requireDb(res)) return;
    const day = String(req.body?.day || '').trim();
    const usdPerOz = Math.round(Number(req.body?.usdPerOz) * 100) / 100;
    const date = new Date(`${day}T00:00:00Z`);
    const problems = [];
    if (!DAY_RE.test(day) || Number.isNaN(date.getTime())) problems.push('Please choose a valid date');
    else {
      if (date.getTime() > Date.now() + 864e5) problems.push('The date cannot be in the future');
      if (date.getTime() < Date.now() - 366 * 864e5) problems.push('The date must be within the last year');
    }
    // Catch typing mistakes (gold trades in the low thousands of dollars an ounce)
    if (!Number.isFinite(usdPerOz) || usdPerOz < 100 || usdPerOz > 20000) problems.push('Price must be between 100 and 20,000 US dollars per ounce');
    if (problems.length) return errorResponse(res, { statusCode: 400, message: problems.join('. ') });

    // Keep the feed's figure for this day, so removing the manual price can bring it back
    const old = await IntlGoldPrice.findOne({ day }).lean();
    const keep = old && !old.manual ? { feedPrice: old.usdPerOz, feedSource: old.source } : {};
    const doc = await IntlGoldPrice.findOneAndUpdate(
      { day },
      { $set: { ...keep, date, usdPerOz, source: MANUAL_SOURCE, manual: true, updatedBy: req.user?._id } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    invalidateManual();
    await requestRebuild(); // the chart's copy built into the website
    return successResponse(res, {
      statusCode: 201,
      message: `International gold price for ${day} saved. It is live on the website.`,
      data: { day: doc.day, usdPerOz: doc.usdPerOz },
    });
  } catch (error) {
    next(error);
  }
};

// DELETE /gold-rates/international/manual/:day : hand the day back to the market feed
const deleteManualPrice = async (req, res, next) => {
  try {
    if (requireDb(res)) return;
    const day = String(req.params.day || '');
    if (!DAY_RE.test(day)) return errorResponse(res, { statusCode: 400, message: 'Invalid date' });
    const entry = await IntlGoldPrice.findOne({ day, manual: true }).lean();
    if (!entry) return errorResponse(res, { statusCode: 404, message: 'No manual price for that date' });
    if (entry.feedPrice) {
      await IntlGoldPrice.updateOne({ day }, {
        $set: { usdPerOz: entry.feedPrice, source: entry.feedSource || '', manual: false },
        $unset: { feedPrice: 1, feedSource: 1, updatedBy: 1 },
      });
    } else {
      await IntlGoldPrice.deleteOne({ day, manual: true });
    }
    invalidateManual();
    cache = { at: 0, points: null };
    await requestRebuild(); // the chart's copy built into the website
    const feedBack = entry.feedPrice || (day === dayKey(new Date()) && !isWeekend(new Date()));
    return successResponse(res, {
      message: feedBack
        ? `Manual price for ${day} removed. The market feed price is used again.`
        : `Manual price for ${day} removed. No feed price was saved for that day, so the chart skips it.`,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { readFeed, getInternationalHistory, listManualPrices, setManualPrice, deleteManualPrice };
