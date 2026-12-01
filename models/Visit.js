const mongoose = require('mongoose');

// One document per browsing session on the public website (a visitor opening the site in a tab).
// visitorId is a random id kept in the visitor's browser, so return visits can be recognised;
// it is not linked to a name, phone or account.
// Location comes from the hosting network (Vercel) and is approximate: country and city level.
const KEEP_DAYS = 180;

const visitSchema = new mongoose.Schema(
  {
    visitorId: { type: String, required: true, index: true },
    sessionId: { type: String, required: true, unique: true },
    ip: { type: String, default: '' },
    country: { type: String, default: '' }, // ISO code, e.g. NP
    countryName: { type: String, default: 'Unknown' },
    region: { type: String, default: '' },
    city: { type: String, default: '' },
    latitude: { type: Number },
    longitude: { type: Number },
    device: { type: String, default: 'desktop' }, // mobile | tablet | desktop
    browser: { type: String, default: '' },
    os: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    referrer: { type: String, default: '' }, // site the visitor came from (host only); '' = direct
    landingPage: { type: String, default: '/' },
    language: { type: String, default: '' }, // browser language
    siteLanguage: { type: String, default: 'en' }, // language chosen on the site
    screen: { type: String, default: '' },
    timezone: { type: String, default: '' },
    pages: [{ _id: false, path: String, at: Date }],
    pageCount: { type: Number, default: 1 },
    startedAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },
    returning: { type: Boolean, default: false },
    isBot: { type: Boolean, default: false },
    flags: [{ type: String }],
  },
  { versionKey: false }
);

visitSchema.index({ startedAt: -1 });
visitSchema.index({ ip: 1, startedAt: -1 });
// Old visits are deleted automatically after KEEP_DAYS
visitSchema.index({ lastSeenAt: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 3600 });

module.exports = mongoose.model('Visit', visitSchema);
module.exports.KEEP_DAYS = KEEP_DAYS;
