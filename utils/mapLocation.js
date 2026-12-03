// Finds the exact point in what staff paste from Google Maps: coordinates, a link or embed code.

const NUM = '(-?\\d{1,3}\\.\\d+)';
const SEP = '(?:,|%2C)(?:\\s|\\+|%20)*';
// [pattern, longitude first, approximate]. Best first: a place's own pin, then typed coordinates,
// then the middle of the map on screen, which may be some way from the place itself.
const PATTERNS = [
  [new RegExp(`!3d${NUM}!4d${NUM}`), false, false],
  [new RegExp(`[?&](?:q|query|destination|daddr|ll)=(?:loc:)?${NUM}${SEP}${NUM}`, 'i'), false, false],
  [new RegExp(`/(?:place|search|dir/[^/]*)/${NUM}${SEP}${NUM}`), false, false],
  [new RegExp(`!2d${NUM}!3d${NUM}`), true, true],
  [new RegExp(`@${NUM},${NUM}`), false, true],
  [new RegExp(`^\\s*\\(?${NUM}\\s*[,\\s]\\s*${NUM}\\)?\\s*$`), false, false],
];
const DMS = /(\d{1,2})°\s*(\d{1,2})['′]\s*([\d.]+)["″]\s*N[\s,+]*(\d{1,3})°\s*(\d{1,2})['′]\s*([\d.]+)["″]\s*E/i;

// All branches are in Nepal; this also catches swapped numbers
const inNepal = (lat, lng) => lat >= 26.3 && lat <= 30.5 && lng >= 80 && lng <= 88.3;
const round = (n) => Math.round(n * 1e6) / 1e6;

const parseLocation = (input) => {
  let text = String(input || '').slice(0, 4000);
  try { text = decodeURIComponent(text); } catch { /* not encoded */ }
  for (const [re, lngFirst, approximate] of PATTERNS) {
    const m = text.match(re);
    if (m) {
      const [a, b] = [Number(m[1]), Number(m[2])];
      return { latitude: round(lngFirst ? b : a), longitude: round(lngFirst ? a : b), approximate };
    }
  }
  const d = text.match(DMS)?.slice(1).map(Number);
  if (d) return { latitude: round(d[0] + d[1] / 60 + d[2] / 3600), longitude: round(d[3] + d[4] / 60 + d[5] / 3600), approximate: false };
  return null;
};

const SHORT = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\/[\w-]+/i;
const GOOGLE = /^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.(com|com\.np))$/i;

// Short links hide the place, so follow them, but only ever to Google's own map addresses
const followShortLink = async (link) => {
  let url = link;
  for (let i = 0; i < 4; i += 1) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.port || u.username || !GOOGLE.test(u.hostname)) return null;
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    const next = res.headers.get('location');
    if (!next) return null;
    url = new URL(next, url).href;
    const found = parseLocation(url);
    if (found) return found;
  }
  return null;
};

const locate = async (input) => {
  const text = String(input || '').trim();
  const short = text.match(SHORT);
  const found = parseLocation(text) || (short && await followShortLink(short[0]));
  if (!found) return { error: 'No exact point was found in that. In Google Maps, right-click the branch (or press and hold on a phone), copy the two numbers and paste them here.' };
  if (!inNepal(found.latitude, found.longitude)) return { error: `That point (${found.latitude}, ${found.longitude}) is not in Nepal. Please check it.` };
  return found;
};

module.exports = { parseLocation, followShortLink, locate, inNepal };
