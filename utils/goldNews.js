const mongoose = require('mongoose');
const GoldNews = require('../models/GoldNews');
const RateAutoUpdate = require('../models/RateAutoUpdate');

// Gold market headlines from OnlineKhabar's public RSS feed. At most three requests a day:
// the first visitor after each time in SLOTS starts one. The claim is atomic, so many visitors
// still make one request, and a failed one is not repeated before the next slot.
const FEED_URL = 'https://english.onlinekhabar.com/tag/gold/feed';
const ORIGIN = 'https://english.onlinekhabar.com/';
const KEY = 'gold-news';
const SLOTS = ['10:00', '12:30', '18:00']; // Nepal time
const FETCH_TIMEOUT_MS = 6000;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|(\w+));/gi, (m, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? m;
    return String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16));
  })
  .replace(/\s+/g, ' ')
  .trim();

// Market news only: the gold tag also carries crime, sports and lost-jewellery stories
const parseFeed = (xml) => {
  const items = String(xml).match(/<item>[\s\S]*?<\/item>/g);
  if (!items) throw new Error('the feed had no articles');
  return items.map((item) => {
    const tag = (name) => decode(item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] || '');
    const categories = [...item.matchAll(/<category>([\s\S]*?)<\/category>/g)].map((m) => decode(m[1]));
    return { title: tag('title').slice(0, 300), link: tag('link'), publishedAt: new Date(tag('pubDate')), categories };
  }).filter((n) => n.link.startsWith(ORIGIN)
    && !Number.isNaN(n.publishedAt.getTime())
    && n.categories.includes('Economy')
    && /\b(gold|silver|bullion)\b/i.test(n.title));
};

const fetchFeed = async () => {
  const res = await fetch(FEED_URL, {
    headers: { Accept: 'application/rss+xml', 'User-Agent': 'GoldNewsReader/1.0' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};

// The switch is on until staff turn it off
const getState = () => RateAutoUpdate.findOneAndUpdate(
  { key: KEY },
  { $setOnInsert: { enabled: true, lastAttemptAt: new Date(0) } },
  { upsert: true, new: true }
).lean();

const setEnabled = (enabled, userId) => RateAutoUpdate.updateOne(
  { key: KEY },
  { $set: { enabled, changedBy: userId, changedAt: new Date() } },
  { upsert: true }
);

// The latest slot of today that has started, or undefined before the first one
const currentSlot = (now) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(now);
  return SLOTS.map((time) => new Date(`${day}T${time}:00+05:45`)).filter((slot) => slot <= now).pop();
};

// Never throws: when the feed is down the saved headlines are still shown
const refreshIfDue = async ({ now = new Date(), getFeed = fetchFeed } = {}) => {
  const slot = currentSlot(now);
  if (!slot) return false;
  let message;
  try {
    const claimed = await RateAutoUpdate.findOneAndUpdate(
      { key: KEY, enabled: true, lastAttemptAt: mongoose.trusted({ $lt: slot }) },
      { $set: { lastAttemptAt: now } }
    );
    if (!claimed) return false;
    const news = parseFeed(await getFeed());
    if (news.length) {
      await GoldNews.bulkWrite(news.map(({ link, title, publishedAt }) => ({
        updateOne: { filter: { link }, update: { $set: { title, publishedAt } }, upsert: true },
      })), { ordered: false });
    }
    message = `Read ${news.length} gold market headlines.`;
  } catch (err) {
    console.error('[Gold news]', err.message);
    message = `Could not read OnlineKhabar: ${err.message}`;
  }
  await RateAutoUpdate.updateOne({ key: KEY }, { $set: { log: [{ at: now, message }] } }).catch(() => {});
  return true;
};

module.exports = { parseFeed, fetchFeed, getState, setEnabled, refreshIfDue };
