// Who is making a request: approximate location, device, browser and network address.
// Location comes from the headers Vercel adds to every request (country / region / city from
// the visitor's IP address), so no outside lookup service receives visitors' addresses.
// Running locally there are no such headers and the location shows as "Local".

const countryNames = (() => {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; }
})();

const header = (req, name) => {
  const v = req.headers[name];
  return typeof v === 'string' ? v.slice(0, 200) : '';
};

const decode = (s) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

const clientIp = (req) => String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 64);

const isLocalIp = (ip) => !ip || ip === '::1' || ip === '127.0.0.1' || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);

const geoFromRequest = (req) => {
  const ip = clientIp(req);
  const country = header(req, 'x-vercel-ip-country').toUpperCase();
  const lat = Number(header(req, 'x-vercel-ip-latitude'));
  const lon = Number(header(req, 'x-vercel-ip-longitude'));
  let countryName = 'Unknown';
  if (/^[A-Z]{2}$/.test(country)) {
    try { countryName = countryNames?.of(country) || country; } catch { countryName = country; }
  } else if (isLocalIp(ip)) {
    countryName = 'Local';
  }
  return {
    ip,
    country: /^[A-Z]{2}$/.test(country) ? country : '',
    countryName,
    region: decode(header(req, 'x-vercel-ip-country-region')),
    city: decode(header(req, 'x-vercel-ip-city')),
    latitude: Number.isFinite(lat) && header(req, 'x-vercel-ip-latitude') ? lat : undefined,
    longitude: Number.isFinite(lon) && header(req, 'x-vercel-ip-longitude') ? lon : undefined,
  };
};

const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|headless|lighthouse|puppeteer|playwright|phantom|selenium|python|curl|wget|httpclient|okhttp|axios|node-fetch|go-http|java\/|libwww|scrapy|postman/i;

const parseAgent = (uaRaw) => {
  const ua = typeof uaRaw === 'string' ? uaRaw.slice(0, 400) : '';
  const device = /iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(ua)
    ? 'tablet'
    : /Mobi|iPhone|iPod|Android|Opera Mini|IEMobile/i.test(ua) ? 'mobile' : 'desktop';

  let browser = 'Other';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) browser = 'Facebook app';
  else if (/Instagram/i.test(ua)) browser = 'Instagram app';
  else if (/TikTok|musical_ly/i.test(ua)) browser = 'TikTok app';
  else if (/Viber/i.test(ua)) browser = 'Viber';
  else if (/Edg(A|iOS)?\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/.test(ua)) browser = 'Samsung Internet';
  else if (/UCBrowser/.test(ua)) browser = 'UC Browser';
  else if (/Firefox|FxiOS/.test(ua)) browser = 'Firefox';
  else if (/CriOS|Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';

  let os = 'Other';
  if (/Windows NT/.test(ua)) os = 'Windows';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Linux/.test(ua)) os = 'Linux';

  return { userAgent: ua, device, browser, os, isBot: !ua || BOT_RE.test(ua) };
};

const visitorInfo = (req) => ({ ...geoFromRequest(req), ...parseAgent(req.headers['user-agent']) });

module.exports = { visitorInfo, geoFromRequest, parseAgent, clientIp };
