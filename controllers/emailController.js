const mongoose = require('mongoose');
const EmailSetting = require('../models/EmailSetting');
const EmailLog = require('../models/EmailLog');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { config: mailConfig, fromAddress } = require('../utils/mailer');
const crypto = require('crypto');
const { EVENTS, EVENT_KEYS, SEVERITIES, getRules, validEmail, sendTest, sendDailySummary, sendSummaryNow } = require('../utils/emailNotify');

const dbReady = () => mongoose.connection.readyState === 1;
const MAX_ADDRESSES = 20;

// Cleans one address list; returns { list } or { error }
const cleanList = (value, label, eventLabel) => {
  const raw = Array.isArray(value) ? value : String(value || '').split(/[,;\s]+/);
  const list = [...new Set(raw.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))];
  const bad = list.find((e) => !validEmail(e) || e.length > 254);
  if (bad) return { error: `${eventLabel}: "${bad}" in ${label} is not a valid email address.` };
  if (list.length > MAX_ADDRESSES) return { error: `${eventLabel}: at most ${MAX_ADDRESSES} addresses in ${label}.` };
  return { list };
};

const cleanRule = (input = {}, current) => {
  const ev = EVENTS.find((e) => e.key === current.key);
  const out = { ...current };
  for (const field of ['to', 'cc', 'bcc']) {
    if (input[field] === undefined) continue;
    const r = cleanList(input[field], field.toUpperCase(), ev.label);
    if (r.error) return { error: r.error };
    out[field] = r.list;
  }
  if (input.enabled !== undefined) out.enabled = input.enabled === true;
  if (input.customerCopy !== undefined) out.customerCopy = Boolean(ev.customer) && input.customerCopy === true;
  if (input.minSeverity !== undefined) {
    if (!SEVERITIES.includes(input.minSeverity)) return { error: `${ev.label}: unknown severity.` };
    out.minSeverity = input.minSeverity;
  }
  if (out.enabled && !out.to.length) return { error: `${ev.label}: add at least one To address, or switch it off.` };
  return { value: out };
};

const status = () => ({ configured: Boolean(mailConfig()), from: fromAddress() });

// GET /api/email/settings
const getEmailSettings = async (req, res, next) => {
  try {
    return successResponse(res, { message: 'Email settings', data: { ...status(), events: EVENTS, rules: await getRules() } });
  } catch (error) {
    next(error);
  }
};

// PUT /api/email/settings  { rules: [{ key, enabled, to, cc, bcc, customerCopy, minSeverity }] }
const updateEmailSettings = async (req, res, next) => {
  try {
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'Database is not connected; settings cannot be saved right now.' });
    const incoming = new Map((Array.isArray(req.body?.rules) ? req.body.rules : []).map((r) => [r?.key, r]));
    const rules = [];
    for (const current of await getRules()) {
      const r = cleanRule(incoming.get(current.key) || {}, current);
      if (r.error) return errorResponse(res, { statusCode: 400, message: r.error });
      rules.push(r.value);
    }
    await EmailSetting.findOneAndUpdate({}, { rules, updatedBy: req.user?._id }, { upsert: true, new: true, setDefaultsOnInsert: true });
    return successResponse(res, { message: 'Email settings saved', data: { ...status(), events: EVENTS, rules: await getRules() } });
  } catch (error) {
    next(error);
  }
};

// POST /api/email/test  { key, to, cc, bcc }  (uses the addresses as typed, saved or not)
const sendTestEmail = async (req, res, next) => {
  try {
    if (!mailConfig()) return errorResponse(res, { statusCode: 400, message: 'Email is not set up on the server yet.' });
    const key = req.body?.key;
    if (!EVENT_KEYS.includes(key)) return errorResponse(res, { statusCode: 400, message: 'Unknown notification type.' });
    const current = (await getRules()).find((r) => r.key === key);
    const r = cleanRule({ ...req.body, enabled: true }, current);
    if (r.error) return errorResponse(res, { statusCode: 400, message: r.error });
    const result = await sendTest(key, r.value);
    if (result.status !== 'sent') return errorResponse(res, { statusCode: 502, message: result.reason || 'The test email was not sent.' });
    return successResponse(res, { message: `Test email sent to ${r.value.to.join(', ')}` });
  } catch (error) {
    next(error);
  }
};

// GET /api/email/logs?event=&status=&limit=
const getEmailLogs = async (req, res, next) => {
  try {
    if (!dbReady()) return successResponse(res, { message: 'Email log', data: [] });
    const filter = {};
    if (EVENT_KEYS.includes(req.query.event)) filter.event = req.query.event;
    if (['sent', 'failed', 'skipped'].includes(req.query.status)) filter.status = req.query.status;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const logs = await EmailLog.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
    return successResponse(res, { message: 'Email log', data: logs });
  } catch (error) {
    next(error);
  }
};

// POST /api/email/daily-summary/send  { day: 'today' | 'yesterday', to, cc, bcc }
const sendSummaryNowHandler = async (req, res, next) => {
  try {
    if (!mailConfig()) return errorResponse(res, { statusCode: 400, message: 'Email is not set up on the server yet.' });
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'Database is not connected.' });
    const day = req.body?.day === 'yesterday' ? 'yesterday' : 'today';
    const current = (await getRules()).find((r) => r.key === 'daily_summary');
    const r = cleanRule({ ...req.body, enabled: true }, current);
    if (r.error) return errorResponse(res, { statusCode: 400, message: r.error });
    const result = await sendSummaryNow(r.value, day);
    if (result.status !== 'sent') return errorResponse(res, { statusCode: 502, message: result.reason || 'The summary was not sent.' });
    return successResponse(res, { message: `${day === 'today' ? "Today's summary so far" : "Yesterday's summary"} sent to ${r.value.to.join(', ')}` });
  } catch (error) {
    next(error);
  }
};

// GET /api/email/daily-summary/run  (the daily Vercel timer)
// When CRON_SECRET is set, Vercel sends it as "Authorization: Bearer <secret>" and only that is accepted.
// Either way it sends at most one summary per Nepal day, to the addresses the superadmin chose.
const runDailySummary = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const given = Buffer.from(String(req.headers.authorization || ''));
    const wanted = Buffer.from(`Bearer ${secret}`);
    if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) return res.status(401).end();
  }
  const result = await sendDailySummary();
  // Same morning timer: WhatsApp reminders for today's appointments (never blocks the summary)
  const wa = require('../utils/whatsapp');
  const reminders = await wa.sendAppointmentReminders()
    .catch((err) => ({ status: 'failed', reason: err.message }));
  // ...and yesterday's delivered / failed answers onto the inbox messages
  const delivery = await wa.syncDeliveryStatus().catch((err) => ({ status: 'failed', reason: err.message }));
  // ...and yesterday's report on WhatsApp for the director and admins (after the sync, so its
  // delivered / failed counts are up to date)
  const report = await wa.sendDailyReport().catch((err) => ({ status: 'failed', reason: err.message }));
  return res.status(200).json({ status: result.status, whatsappReminders: reminders, whatsappDelivery: delivery, whatsappReport: report });
};

module.exports = { getEmailSettings, updateEmailSettings, sendTestEmail, getEmailLogs, runDailySummary, sendSummaryNowHandler };
