const mongoose = require('mongoose');
const IntlGoldPrice = require('../models/IntlGoldPrice');
const { successResponse, errorResponse } = require('../utils/apiResponse');

// International gold price history (USD / troy ounce).
// Source: Yahoo Finance daily closes for COMEX gold futures (GC=F), fetched by the server
// (never by the browser), cached in memory for an hour and saved to MongoDB, which is
// served instead whenever the feed is unreachable.
const FEED_URL = 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=1y&interval=1d';
const SOURCE = 'COMEX gold futures (GC=F)';
const CACHE_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 6000;

let cache = { at: 0, points: null };
let inflight = null;

const dayKey = (d) => d.toISOString().slice(0, 10);

const fetchFeed = async () => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(FEED_URL, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`feed HTTP ${res.status}`);
    const json = await res.json();
    const r = json?.chart?.result?.[0];
    const ts = r?.timestamp || [];
    const close = r?.indicators?.quote?.[0]?.close || [];
    const byDay = new Map();
    ts.forEach((t, i) => {
      const v = close[i];
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return;
      const date = new Date(t * 1000);
      byDay.set(dayKey(date), { date, usdPerOz: Math.round(v * 100) / 100 });
    });
    const points = [...byDay.entries()]
      .map(([day, p]) => ({ day, ...p }))
      .sort((a, b) => a.date - b.date);
    if (points.length < 2) throw new Error('feed returned no prices');
    return points;
  } finally {
    clearTimeout(timer);
  }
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

const getPoints = async () => {
  if (cache.points && Date.now() - cache.at < CACHE_MS) return { points: cache.points, live: true };
  if (!inflight) {
    inflight = fetchFeed()
      .then(async (points) => {
        cache = { at: Date.now(), points };
        saveToDb(points).catch((e) => console.error('IntlGoldPrice save failed:', e.message));
        return { points, live: true };
      })
      .catch(async (e) => {
        console.error('International gold feed unavailable:', e.message);
        const points = await loadFromDb();
        if (points.length) cache = { at: Date.now() - CACHE_MS + 5 * 60 * 1000, points }; // retry feed in 5 min
        return { points, live: false };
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

    const doc = await IntlGoldPrice.findOneAndUpdate(
      { day },
      { $set: { date, usdPerOz, source: MANUAL_SOURCE, manual: true, updatedBy: req.user?._id } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    invalidateManual();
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
    const removed = await IntlGoldPrice.findOneAndDelete({ day, manual: true }).lean();
    if (!removed) return errorResponse(res, { statusCode: 404, message: 'No manual price for that date' });
    invalidateManual();
    cache = { at: 0, points: null }; // refetch so the feed's own figure for that day comes back
    return successResponse(res, { message: `Manual price for ${day} removed. The market feed price is used again.` });
  } catch (error) {
    next(error);
  }
};

module.exports = { getInternationalHistory, listManualPrices, setManualPrice, deleteManualPrice };
