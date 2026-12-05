const mongoose = require('mongoose');
const SecurityEvent = require('../models/SecurityEvent');
const { visitorInfo } = require('./visitorInfo');
const { notifySecurity } = require('./emailNotify');

// Records unusual activity for the admin "Unusual activity" list. Never throws and never slows
// the request it describes: callers don't await it, and errors are only logged.
//
// Repeats of the same type from the same network (and account) within one hour add to one
// record's count. `escalateAt`: once the count reaches it, the record becomes high severity.
const record = ({ type, severity = 'medium', req, email = '', user, path = '', detail = '', status = 'open', escalateAt }) => {
  if (mongoose.connection.readyState !== 1) return Promise.resolve(null);
  const info = visitorInfo(req);
  const now = new Date();
  const bucket = new Date(now);
  bucket.setMinutes(0, 0, 0);
  const filter = { type, ip: info.ip, email: String(email || '').slice(0, 254), bucket };
  return SecurityEvent.findOneAndUpdate(
    filter,
    {
      $inc: { count: 1 },
      $set: {
        lastAt: now,
        country: info.country,
        countryName: info.countryName,
        city: info.city,
        device: info.device,
        browser: info.browser,
        os: info.os,
        userAgent: info.userAgent,
        ...(path ? { path: String(path).slice(0, 200) } : {}),
        ...(detail ? { detail: String(detail).slice(0, 300) } : {}),
        ...(user ? { user } : {}),
      },
      $setOnInsert: { severity, status, firstAt: now },
    },
    { upsert: true, new: true }
  )
    .then(async (doc) => {
      // Repeated attempts: raise severity and re-open if someone had marked it reviewed
      const escalated = Boolean(escalateAt && doc && doc.count >= escalateAt && doc.severity !== 'high');
      if (escalated) {
        await SecurityEvent.updateOne({ _id: doc._id }, { severity: 'high', status: 'open' });
      }
      // Email the first one this hour, and again if repeats make it serious
      if (doc && (doc.count === 1 || escalated)) await notifySecurity(doc, { escalated });
      return doc;
    })
    .catch((err) => {
      if (err?.code !== 11000) console.warn(`[Security log] ${err.message}`);
      return null;
    });
};

// A staff member signed in. Every sign-in is kept as an information entry (sign-in history);
// one from a place or device this account has not used before is also raised as an alert.
const noteStaffLogin = async (req, user) => {
  if (mongoose.connection.readyState !== 1 || !user?._id) return;
  try {
    const info = visitorInfo(req);
    const mine = { user: user._id, type: 'staff_login' };
    const [hasHistory, samePlace, sameDevice] = await Promise.all([
      SecurityEvent.exists(mine),
      SecurityEvent.exists({ ...mine, country: info.country, city: info.city }),
      SecurityEvent.exists({ ...mine, browser: info.browser, os: info.os, device: info.device }),
    ]);
    const where = [info.city, info.countryName].filter(Boolean).join(', ') || 'an unknown place';
    await record({
      type: 'staff_login', severity: 'info', status: 'reviewed', req, email: user.email, user: user._id,
      detail: `${user.name || user.email} (${user.role}) signed in from ${where}.`,
    });
    if (hasHistory && (!samePlace || !sameDevice)) {
      const what = [!samePlace && `a new place (${where})`, !sameDevice && `a new device (${info.browser} on ${info.os}, ${info.device})`]
        .filter(Boolean).join(' and ');
      await record({
        type: 'new_login_location', severity: info.country && info.country !== 'NP' ? 'high' : 'medium',
        req, email: user.email, user: user._id,
        detail: `${user.name || user.email} signed in from ${what}. If this was not them, change the password and deactivate the account.`,
      });
    }
  } catch (err) {
    console.warn(`[Security log] ${err.message}`);
  }
};

module.exports = { record, noteStaffLogin };
