const mongoose = require('mongoose');
const Visit = require('../models/Visit');
const SecurityEvent = require('../models/SecurityEvent');
const { visitorInfo } = require('../utils/visitorInfo');
const securityLog = require('../utils/securityLog');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const trusted = (o) => mongoose.trusted(o);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TZ = 'Asia/Kathmandu';
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_PAGES = 100;

// Unusual-activity thresholds
const RAPID_PAGES = 80; // page views in one session...
const RAPID_MINUTES = 10; // ...within this many minutes
const MANY_SESSIONS = 60; // new sessions from one network in 24 hours (shared mobile networks are common in Nepal, so this is high)
const HIDDEN_PAGES = ['/staff-register'];

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Path only: query strings and fragments can carry personal details, so they are dropped
const cleanPath = (v) => {
  const p = str(v, 300).split(/[?#]/)[0];
  return p.startsWith('/') ? p.slice(0, 200) : '';
};

// Host of the referring site; our own pages and empty values count as direct
const referrerHost = (v, req) => {
  const r = str(v, 500);
  if (!r) return '';
  try {
    const host = new URL(r).hostname.replace(/^www\./, '').toLowerCase();
    const own = [req.headers.origin, req.headers.referer]
      .filter((x) => typeof x === 'string')
      .map((x) => { try { return new URL(x).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } });
    if (own.includes(host) || host === 'localhost') return '';
    return host.slice(0, 100);
  } catch {
    return '';
  }
};

// ---------- Public: record a page view ----------
// Body: { visitorId, sessionId, path, referrer, lang, siteLang, screen, tz }
// Answers 204 whatever happens, so the website never shows an error for this.
const trackVisit = async (req, res) => {
  try {
    const visitorId = str(req.body.visitorId, 64);
    const sessionId = str(req.body.sessionId, 64);
    const path = cleanPath(req.body.path);
    if (!ID_RE.test(visitorId) || !ID_RE.test(sessionId) || !path || mongoose.connection.readyState !== 1) {
      return res.status(204).end();
    }
    const now = new Date();

    // Existing session: add the page
    const addPage = () => Visit.findOneAndUpdate(
      { sessionId },
      {
        $set: { lastSeenAt: now },
        $inc: { pageCount: 1 },
        $push: { pages: { $each: [{ path, at: now }], $slice: -MAX_PAGES } },
      },
      { new: true, projection: { pageCount: 1, startedAt: 1, flags: 1, visitorId: 1 } }
    );

    let visit = await addPage();
    let created = false;
    if (!visit) {
      const info = visitorInfo(req);
      const returning = Boolean(await Visit.exists({ visitorId }));
      try {
        visit = await Visit.create({
          ...info,
          visitorId,
          sessionId,
          referrer: referrerHost(req.body.referrer, req),
          landingPage: path,
          language: str(req.body.lang, 20),
          siteLanguage: req.body.siteLang === 'ne' ? 'ne' : 'en',
          screen: /^\d{2,5}x\d{2,5}$/.test(str(req.body.screen, 12)) ? str(req.body.screen, 12) : '',
          timezone: str(req.body.tz, 50),
          pages: [{ path, at: now }],
          pageCount: 1,
          startedAt: now,
          lastSeenAt: now,
          returning,
        });
        created = true;
      } catch (err) {
        if (err.code !== 11000) throw err;
        visit = await addPage(); // the same session was created by a parallel request
      }

      // Many new sessions from one network in a day
      if (created && !info.isBot && info.ip) {
        const recent = await Visit.countDocuments({ ip: info.ip, startedAt: trusted({ $gte: new Date(now - 24 * 3600 * 1000) }) });
        if (recent === MANY_SESSIONS || recent === MANY_SESSIONS * 3) {
          await securityLog.record({
            type: 'many_sessions', severity: recent >= MANY_SESSIONS * 3 ? 'high' : 'medium', req, path,
            detail: `${recent} separate visits from this network address in the last 24 hours. Can be normal on a shared mobile network; repeated high numbers suggest an automated tool.`,
          });
        }
      }
    }

    if (visit && !visit.flags?.includes('hidden_page') && HIDDEN_PAGES.includes(path)) {
      await Visit.updateOne({ _id: visit._id }, { $addToSet: { flags: 'hidden_page' } });
      await securityLog.record({
        type: 'hidden_page', severity: 'low', req, path,
        detail: 'Opened the unlisted staff sign-up page. Expected only when a new staff member is joining.',
      });
    }

    // Very fast browsing in one session
    if (visit && visit.pageCount >= RAPID_PAGES && !visit.flags?.includes('rapid')
      && now - new Date(visit.startedAt) <= RAPID_MINUTES * 60 * 1000) {
      await Visit.updateOne({ _id: visit._id }, { $addToSet: { flags: 'rapid' } });
      await securityLog.record({
        type: 'rapid_browsing', severity: 'medium', req, path,
        detail: `${visit.pageCount} pages opened within ${RAPID_MINUTES} minutes. People rarely browse this fast; this often means copying (scraping) the site.`,
      });
    }
  } catch (err) {
    console.warn(`[Analytics] ${err.message}`);
  }
  return res.status(204).end();
};

// ---------- Staff: overview numbers ----------
const DAY_MS = 24 * 3600 * 1000;
const daysParam = (v) => Math.min(Math.max(parseInt(v, 10) || 30, 1), 180);
const top = (field, limit = 8) => [
  { $group: { _id: field, count: { $sum: 1 } } },
  { $sort: { count: -1 } },
  { $limit: limit },
];

const getSummary = async (req, res, next) => {
  try {
    const days = daysParam(req.query.days);
    const now = new Date();
    const since = new Date(now - days * DAY_MS);
    // Midnight in Nepal (UTC+5:45 all year)
    const startOfToday = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now)}T00:00:00+05:45`);

    const [facet] = await Visit.aggregate([
      { $match: { startedAt: { $gte: since }, isBot: { $ne: true } } },
      {
        $facet: {
          totals: [{
            $group: {
              _id: null,
              sessions: { $sum: 1 },
              pageViews: { $sum: '$pageCount' },
              visitors: { $addToSet: '$visitorId' },
              returning: { $sum: { $cond: ['$returning', 1, 0] } },
              singlePage: { $sum: { $cond: [{ $lte: ['$pageCount', 1] }, 1, 0] } },
              durationMs: { $sum: { $subtract: ['$lastSeenAt', '$startedAt'] } },
            },
          }, { $project: { _id: 0, sessions: 1, pageViews: 1, returning: 1, singlePage: 1, durationMs: 1, visitors: { $size: '$visitors' } } }],
          daily: [
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$startedAt', timezone: TZ } },
                sessions: { $sum: 1 },
                pageViews: { $sum: '$pageCount' },
                visitors: { $addToSet: '$visitorId' },
              },
            },
            { $project: { _id: 0, day: '$_id', sessions: 1, pageViews: 1, visitors: { $size: '$visitors' } } },
            { $sort: { day: 1 } },
          ],
          countries: top('$countryName', 10),
          cities: [
            { $match: { city: { $ne: '' } } },
            { $group: { _id: { city: '$city', country: '$countryName' }, count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 10 },
          ],
          devices: top('$device', 3),
          browsers: top('$browser', 8),
          os: top('$os', 6),
          referrers: top('$referrer', 8),
          languages: top('$siteLanguage', 2),
          pages: [
            { $unwind: '$pages' },
            { $group: { _id: '$pages.path', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 10 },
          ],
          today: [
            { $match: { startedAt: { $gte: startOfToday } } },
            { $group: { _id: null, sessions: { $sum: 1 }, visitors: { $addToSet: '$visitorId' } } },
            { $project: { _id: 0, sessions: 1, visitors: { $size: '$visitors' } } },
          ],
        },
      },
    ]);

    const [onlineNow, bots, openAlerts, highAlerts] = await Promise.all([
      Visit.countDocuments({ lastSeenAt: trusted({ $gte: new Date(now - 5 * 60 * 1000) }), isBot: trusted({ $ne: true }) }),
      Visit.countDocuments({ startedAt: trusted({ $gte: since }), isBot: true }),
      SecurityEvent.countDocuments({ status: 'open', severity: trusted({ $ne: 'info' }) }),
      SecurityEvent.countDocuments({ status: 'open', severity: 'high' }),
    ]);

    const list = (rows) => rows.map((r) => ({ name: r._id || '', count: r.count }));
    return successResponse(res, {
      message: 'Visitor summary',
      data: {
        days,
        since,
        totals: facet.totals[0] || { sessions: 0, pageViews: 0, visitors: 0, returning: 0, singlePage: 0, durationMs: 0 },
        today: facet.today[0] || { sessions: 0, visitors: 0 },
        onlineNow,
        bots,
        openAlerts,
        highAlerts,
        daily: facet.daily,
        countries: list(facet.countries),
        cities: facet.cities.map((r) => ({ name: r._id.city, country: r._id.country, count: r.count })),
        devices: list(facet.devices),
        browsers: list(facet.browsers),
        os: list(facet.os),
        referrers: list(facet.referrers),
        languages: list(facet.languages),
        pages: list(facet.pages),
      },
    });
  } catch (err) {
    next(err);
  }
};

// ---------- Staff: list of visits ----------
// Query: page, limit, q (city, country, IP, page or referrer), device, country, days, flagged, bots
const LIST_FIELDS = '-pages -userAgent';

const listVisits = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 5), 100);
    const days = daysParam(req.query.days);
    const filter = { startedAt: trusted({ $gte: new Date(Date.now() - days * DAY_MS) }) };
    filter.isBot = req.query.bots === 'only' ? true : trusted({ $ne: true });
    if (['mobile', 'tablet', 'desktop'].includes(req.query.device)) filter.device = req.query.device;
    if (typeof req.query.country === 'string' && req.query.country) filter.countryName = req.query.country.slice(0, 60);
    if (req.query.flagged === '1') filter.flags = trusted({ $exists: true, $ne: [] });
    if (req.query.visitorId && ID_RE.test(req.query.visitorId)) filter.visitorId = req.query.visitorId;
    const q = str(req.query.q, 80);
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ city: rx }, { countryName: rx }, { region: rx }, { ip: rx }, { landingPage: rx }, { referrer: rx }, { browser: rx }];
    }

    const [rows, total] = await Promise.all([
      Visit.find(filter).select(LIST_FIELDS).sort({ startedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Visit.countDocuments(filter),
    ]);
    return successResponse(res, {
      message: 'Visits',
      data: rows,
      pagination: { page, limit, total, pages: Math.max(Math.ceil(total / limit), 1) },
    });
  } catch (err) {
    next(err);
  }
};

// ---------- Staff: one visit in full, with the same visitor's other visits ----------
const getVisit = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return errorResponse(res, { statusCode: 400, message: 'Invalid visit id' });
    const visit = await Visit.findById(req.params.id).lean();
    if (!visit) return errorResponse(res, { statusCode: 404, message: 'Visit not found' });
    const [history, totalVisits, sameNetwork, alerts] = await Promise.all([
      Visit.find({ visitorId: visit.visitorId, _id: trusted({ $ne: visit._id }) })
        .select('startedAt lastSeenAt pageCount landingPage city countryName device browser')
        .sort({ startedAt: -1 }).limit(20).lean(),
      Visit.countDocuments({ visitorId: visit.visitorId }),
      visit.ip
        ? Visit.countDocuments({ ip: visit.ip, startedAt: trusted({ $gte: new Date(Date.now() - DAY_MS) }) })
        : 0,
      visit.ip
        ? SecurityEvent.find({ ip: visit.ip }).sort({ lastAt: -1 }).limit(10).lean()
        : [],
    ]);
    const firstSeen = await Visit.findOne({ visitorId: visit.visitorId }).sort({ startedAt: 1 }).select('startedAt').lean();
    return successResponse(res, {
      message: 'Visit',
      data: { visit, history, totalVisits, firstSeen: firstSeen?.startedAt, sameNetwork24h: sameNetwork, alerts },
    });
  } catch (err) {
    next(err);
  }
};

// ---------- Staff: unusual activity ----------
// Query: status (open | reviewed | all), severity, type, page, limit, includeLogins (1 = show staff sign-ins too)
const listAlerts = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 5), 100);
    const filter = {};
    if (['open', 'reviewed'].includes(req.query.status)) filter.status = req.query.status;
    if (['low', 'medium', 'high', 'info'].includes(req.query.severity)) filter.severity = req.query.severity;
    else if (req.query.includeLogins !== '1') filter.severity = trusted({ $ne: 'info' });
    if (typeof req.query.type === 'string' && /^[a-z_]{3,40}$/.test(req.query.type)) filter.type = req.query.type;

    const [rows, total] = await Promise.all([
      SecurityEvent.find(filter).sort({ lastAt: -1 }).skip((page - 1) * limit).limit(limit)
        .populate('user', 'name email role').populate('reviewedBy', 'name').lean(),
      SecurityEvent.countDocuments(filter),
    ]);
    return successResponse(res, {
      message: 'Unusual activity',
      data: rows,
      pagination: { page, limit, total, pages: Math.max(Math.ceil(total / limit), 1) },
    });
  } catch (err) {
    next(err);
  }
};

// Mark one alert reviewed (or open again). Body: { status }
const updateAlert = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return errorResponse(res, { statusCode: 400, message: 'Invalid id' });
    const status = req.body.status === 'open' ? 'open' : 'reviewed';
    const doc = await SecurityEvent.findByIdAndUpdate(
      req.params.id,
      { status, reviewedBy: status === 'reviewed' ? req.user._id : undefined },
      { new: true }
    ).lean();
    if (!doc) return errorResponse(res, { statusCode: 404, message: 'Not found' });
    return successResponse(res, { message: status === 'reviewed' ? 'Marked as reviewed' : 'Opened again', data: doc });
  } catch (err) {
    next(err);
  }
};

const reviewAllAlerts = async (req, res, next) => {
  try {
    const r = await SecurityEvent.updateMany({ status: 'open' }, { status: 'reviewed', reviewedBy: req.user._id });
    return successResponse(res, { message: `${r.modifiedCount} marked as reviewed`, data: { modified: r.modifiedCount } });
  } catch (err) {
    next(err);
  }
};

module.exports = { trackVisit, getSummary, listVisits, getVisit, listAlerts, updateAlert, reviewAllAlerts };
