const mongoose = require('mongoose');
const GoldRate = require('../models/GoldRate');
const RateAutoUpdate = require('../models/RateAutoUpdate');
const { CONVERSIONS } = require('../config/constants');
const { requestRebuild } = require('./rebuildSite');

// Publishes the day's FENEGOSIDA gold and silver rates automatically.
// From 10:30 Nepal time: one attempt every 5 minutes, at most 10 a day, ending at the first success.
// There is no timer on Vercel, so runIfDue() is called by website visits, the daily cron and the
// tick address; the claim below is atomic, so any number of callers still makes one attempt per slot.
const FEED_URL = 'https://api.fenegosida.org/api/website/v1/Dashboard/today';
const FETCH_TIMEOUT_MS = 7000;
const KEY = 'fenegosida';
const START = '10:30';
const INTERVAL_MIN = 5;
const MAX_ATTEMPTS = 10;
const MAX_MOVE = 0.15; // same limit as the admin form, where staff must confirm
const NOTE = 'FENEGOSIDA daily rate (auto-update)';

const trusted = (o) => mongoose.trusted(o);
const nepalDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(d);
const startOf = (day) => new Date(`${day}T${START}:00+05:45`);
const midnightOf = (day) => new Date(`${day}T00:00:00+05:45`);

const fetchFeed = async () => {
  const res = await fetch(FEED_URL, {
    headers: { Accept: 'application/json', 'User-Agent': 'DailyRateSync/1.0' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`FENEGOSIDA answered HTTP ${res.status}`);
  return res.json();
};

// Feed rows are named in Nepali, e.g. "छापावाल सुन (१ तोला)". Despite its name, todayBaseRatePerGram
// holds the price for the quantity in the row's name. Throws if anything looks unexpected.
const parseFeed = (rows) => {
  if (!Array.isArray(rows)) throw new Error('FENEGOSIDA sent an unexpected answer');
  const pick = (metal, unit) => {
    const hits = rows.filter((r) => typeof r?.rateType === 'string' && r.rateType.includes(metal) && r.rateType.includes(unit));
    const price = Number(hits[0]?.todayBaseRatePerGram);
    if (hits.length !== 1 || !Number.isFinite(price) || price <= 0) throw new Error('FENEGOSIDA price list was incomplete');
    return { price, day: nepalDay(new Date(hits[0].todayDate)) };
  };
  const read = (metal, label) => {
    const tola = pick(metal, 'तोला');
    const ten = pick(metal, 'ग्राम');
    // The two published quantities must agree, otherwise the figures were read or typed wrongly
    const expected = (ten.price / 10) * CONVERSIONS.tolaToGrams;
    if (Math.abs(tola.price - expected) / expected > 0.02) throw new Error(`FENEGOSIDA ${label} tola and 10 gram prices do not agree`);
    return { ...tola, ten: ten.price };
  };
  const gold = read('छापावाल', 'gold');
  const silver = read('चाँदी', 'silver');
  return {
    goldTola: gold.price,
    gold10Gram: gold.ten,
    silverTola: silver.price,
    silver10Gram: silver.ten,
    day: gold.day < silver.day ? gold.day : silver.day,
  };
};

const publish = async ({ goldTola, gold10Gram, silverTola, silver10Gram }, previous, now) => {
  const round2 = (v) => Math.round(v * 100) / 100;
  const goldGram = round2(goldTola / CONVERSIONS.tolaToGrams);
  const prev = previous?.rates?.find((r) => r.carat === '24K');
  const changeValue = prev?.buyRatePerGram ? round2(goldGram - prev.buyRatePerGram) : 0;
  let marketTrend = 'stable';
  if (changeValue > 0) marketTrend = 'up';
  else if (changeValue < 0) marketTrend = 'down';
  const doc = await GoldRate.create({
    rateDate: now,
    currency: 'NPR',
    rates: [{
      carat: '24K',
      purity: '99.9% (Chhapawal Fine)',
      buyRatePerGram: goldGram,
      sellRatePerGram: goldGram,
      buyRatePerTola: goldTola,
      sellRatePerTola: goldTola,
      sellRatePer10Gram: gold10Gram,
    }],
    silverRatePerGram: round2(silverTola / CONVERSIONS.tolaToGrams),
    silverRatePerKg: Math.round((silverTola / CONVERSIONS.tolaToGrams) * 1000),
    silverRatePerTola: silverTola,
    silverRatePer10Gram: silver10Gram,
    marketTrend,
    changeValue,
    changePercentage: prev?.buyRatePerGram ? round2((changeValue / prev.buyRatePerGram) * 100) : 0,
    notes: NOTE,
    isCurrent: true,
  });
  // New rate first, then retire the old ones, so the website is never without a current rate
  await GoldRate.updateMany({ isCurrent: true, _id: trusted({ $ne: doc._id }) }, { $set: { isCurrent: false } });
  // The website shows today's rate built into its pages: rebuild them with the new one
  await requestRebuild();
};

const rateExistsToday = (day) => GoldRate.exists({ rateDate: trusted({ $gte: midnightOf(day) }) });
const ALREADY = { status: 'staff', message: "Today's rate was already published, so nothing was changed." };

// One attempt. Returns { status, message }; status 'waiting' means try again later.
const attempt = async (day, now, getFeed) => {
  if (await rateExistsToday(day)) return { ...ALREADY };
  const feed = parseFeed(await getFeed());
  if (feed.day !== day) return { status: 'waiting', message: `FENEGOSIDA has not published today's rate yet (latest: ${feed.day}).` };

  const previous = await GoldRate.findOne({ isCurrent: true }).sort({ rateDate: -1 }).lean();
  const moves = [
    ['Gold', previous?.rates?.find((r) => r.carat === '24K')?.sellRatePerTola, feed.goldTola],
    ['Silver', previous?.silverRatePerTola, feed.silverTola],
  ].filter(([, from, to]) => from && Math.abs(to - from) / from > MAX_MOVE);
  if (moves.length) {
    const list = moves.map(([name, from, to]) => `${name} Rs ${from} → Rs ${to} per tola`).join('; ');
    return { status: 'held', message: `Not published: ${list} is a change above 15%. Please check it and publish by hand.` };
  }
  // Staff may have published while the feed was loading
  if (await rateExistsToday(day)) return { ...ALREADY };
  await publish(feed, previous, now);
  return { status: 'published', message: `Published: gold Rs ${feed.goldTola}, silver Rs ${feed.silverTola} per tola.` };
};

const runIfDue = async ({ now = new Date(), getFeed = fetchFeed } = {}) => {
  if (mongoose.connection.readyState !== 1) return null;
  const day = nepalDay(now);
  if (now < startOf(day)) return null;

  // First call of the day: clear yesterday's state
  await RateAutoUpdate.updateOne(
    { key: KEY, enabled: true, day: trusted({ $ne: day }) },
    { $set: { day, status: 'waiting', attempts: 0, lastAttemptAt: new Date(0), log: [] } }
  );
  // Claim the attempt (10 s of slack, so a 5-minute timer that fires slightly early still counts)
  const claimed = await RateAutoUpdate.findOneAndUpdate(
    {
      key: KEY,
      enabled: true,
      day,
      status: 'waiting',
      attempts: trusted({ $lt: MAX_ATTEMPTS }),
      lastAttemptAt: trusted({ $lte: new Date(now.getTime() - INTERVAL_MIN * 60000 + 10000) }),
    },
    { $set: { lastAttemptAt: now }, $inc: { attempts: 1 } },
    { new: true }
  ).lean();
  if (!claimed) return null;

  let result;
  try {
    result = await attempt(day, now, getFeed);
  } catch (err) {
    console.error('[Rate auto-update]', err.message);
    result = {
      status: 'waiting',
      message: err.name === 'TimeoutError' ? 'FENEGOSIDA did not answer in time.' : `Could not read the rate: ${err.message}`,
    };
  }
  if (result.status === 'waiting' && claimed.attempts >= MAX_ATTEMPTS) result.status = 'not_found';
  await RateAutoUpdate.updateOne(
    { key: KEY, day },
    { $set: { status: result.status }, $push: { log: { at: now, message: result.message } } }
  );
  return { ...result, attempts: claimed.attempts };
};

// For callers that must not be disturbed: never throws, and asks the database at most every 30 s
let quietUntil = 0;
const safeRun = async () => {
  if (Date.now() < quietUntil) return;
  quietUntil = Date.now() + 30000;
  try {
    await runIfDue();
  } catch (err) {
    console.error('[Rate auto-update]', err.message);
  }
};

const getState = async () => {
  const s = await RateAutoUpdate.findOne({ key: KEY }).populate('changedBy', 'name').lean();
  const today = s?.day === nepalDay(new Date());
  return {
    enabled: Boolean(s?.enabled),
    changedBy: s?.changedBy?.name || null,
    changedAt: s?.changedAt || null,
    maxAttempts: MAX_ATTEMPTS,
    status: today ? s.status : null,
    attempts: today ? s.attempts : 0,
    log: today ? s.log : [],
  };
};

const setEnabled = (enabled, userId) => RateAutoUpdate.updateOne(
  { key: KEY },
  { $set: { enabled, changedBy: userId, changedAt: new Date() } },
  { upsert: true }
);

// The rate on FENEGOSIDA right now, for the admin form. Publishes nothing and uses no attempt.
const fetchNow = async () => {
  const feed = parseFeed(await fetchFeed());
  return { ...feed, isToday: feed.day === nepalDay(new Date()) };
};

module.exports = { fetchNow, runIfDue, safeRun, getState, setEnabled, parseFeed, fetchFeed };
