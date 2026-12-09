// WhatsApp module: the admin inbox and the provider's webhook.
// Follows "WhatsApp Module API Documentation" (paths, fields), adapted to this server:
//   - answers have the documented shapes at the top level (e.g. { total, page, limit, data },
//     { messages }, { success, reminderId }); IDs are database IDs (text), not numbers;
//   - conversations, history, reminders and counts are kept in our own database, filled by the
//     webhook (incoming) and by utils/whatsapp.js (everything we send);
//   - no Socket.IO: the backend runs as Vercel serverless functions, which cannot hold a socket
//     open, so the admin inbox asks for new messages every few seconds instead;
//   - free-text replies and AI assistants need provider endpoints that are not documented yet
//     (https://developers.aakashdial.com/docs/whatsapp/intro): until then they answer
//     "not available" rather than guessing.
const crypto = require('crypto');
const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const WhatsappAudience = require('../models/WhatsappAudience');
const WhatsappMessage = require('../models/WhatsappMessage');
const WhatsappReminder = require('../models/WhatsappReminder');
const User = require('../models/User');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { str, isId } = require('../utils/contentHelpers');
const {
  account, templateStatus, toE164, nepalMobile, audienceFor, TEMPLATES, buildDailyReport, sendDailyReport,
  EVENTS, ADMIN_ALERTS, notifySwitches, adminRecipients, adminNumbersFor,
} = require('../utils/whatsapp');

const trusted = (obj) => mongoose.trusted(obj);
const dbReady = () => mongoose.connection.readyState === 1;
const needDb = (res) => (dbReady() ? false : errorResponse(res, { statusCode: 503, message: 'The database is not available. Please try again shortly.' }));
const DAY = 24 * 60 * 60 * 1000;
const NOT_YET = 'The WhatsApp provider has not given us this feature\'s API yet, so it is switched off.';

// ---------- Shapes sent to the admin page (field names as in the module docs) ----------
const audienceOut = (a) => ({
  id: String(a._id),
  name: a.name || '',
  phone_number: a.phoneNumber,
  status: a.optedOut ? 'opted_out' : a.status,
  last_message: a.lastMessage || '',
  last_message_date_time: a.lastMessageAt,
  unread_count: a.unreadCount || 0,
  opted_out: Boolean(a.optedOut),
  // WhatsApp allows free-text replies only within 24 hours of the customer's last message
  reply_window_open: Boolean(a.lastInboundAt && Date.now() - new Date(a.lastInboundAt).getTime() < DAY),
  ai_agent_status: Boolean(a.aiAgentStatus),
  ai_agent_id: a.aiAgentId || null,
  app_id: a.appId || null,
  created_at: a.createdAt,
  updated_at: a.updatedAt,
});
const parseJson = (s) => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };
const messageOut = (m) => ({
  id: String(m._id),
  message_id: m.messageId || null,
  message_type: m.messageType,
  template: m.template || null,
  message: m.message,
  direction: m.direction,
  source: m.source,
  destination: m.destination,
  status: m.status,
  error: m.error || null,
  app_id: m.appId || null,
  timestamp: m.providerTimestamp ? Math.floor(new Date(m.providerTimestamp).getTime() / 1000) : null,
  received_at: m.direction === 'in' ? m.createdAt : null,
  created_at: m.createdAt,
  payload_json: parseJson(m.payloadJson),
});
const reminderOut = (r) => ({
  id: String(r._id),
  audience_id: String(r.audience?._id || r.audience),
  audience: r.audience?.phoneNumber ? audienceOut(r.audience) : undefined,
  title: r.title,
  description: r.description,
  reminder_date: r.reminderDate,
  done: r.done,
  created_at: r.createdAt,
});

// ---------- GET /whatsapp/status : what is switched on ----------
const getStatus = async (req, res, next) => {
  try {
    const s = dbReady() ? await Setting.findOne().select('+whatsappStaffNumbers +whatsappSummaryNumbers +whatsappAdminRecipients +whatsappNotify').lean() : null;
    return successResponse(res, {
      data: {
        enabled: Boolean(account()),
        canReply: false,
        assistantsAvailable: false,
        notAvailableReason: NOT_YET,
        webhookProtected: Boolean(process.env.WHATSAPP_WEBHOOK_TOKEN),
        templates: await templateStatus(),
        // Set in the Notifications tab
        staffNumbers: s ? adminNumbersFor(s, 'booking_web') : [],
        summaryNumbers: s ? adminNumbersFor(s, 'daily_report') : [],
      },
    });
  } catch (error) { next(error); }
};

// ---------- Notifications: which messages go to customers and admins, and to which admin numbers ----------
const MAX_ADMINS = 10;
const notificationsOut = async (s) => {
  const templates = Object.fromEntries((await templateStatus()).map((t) => [t.key, t]));
  const on = notifySwitches(s);
  const side = (event, key) => {
    const name = EVENTS[event][key];
    if (!name) return null;
    const t = templates[name];
    return { on: on[event][key], template: name, templateLabel: t.label, templateId: t.templateId, ready: t.ready };
  };
  return {
    enabled: Boolean(account()),
    events: Object.entries(EVENTS).map(([key, e]) => ({ key, label: e.label, customer: side(key, 'customer'), staff: side(key, 'staff') })),
    adminAlerts: ADMIN_ALERTS.map((key) => ({ key, label: EVENTS[key].label })),
    recipients: adminRecipients(s),
  };
};
const readSettings = async () => (await Setting.findOne().select('+whatsappStaffNumbers +whatsappSummaryNumbers +whatsappAdminRecipients +whatsappNotify').lean()) || {};

// GET /whatsapp/notifications
const getNotifications = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    return successResponse(res, { data: await notificationsOut(await readSettings()) });
  } catch (error) { next(error); }
};

// PUT /whatsapp/notifications (superadmin)
//   { events: { booking_web: { customer: true, staff: false }, ... },
//     recipients: [{ name: 'Director', phone: '98XXXXXXXX', alerts: ['booking_web', 'daily_report'] }] }
// Either part may be left out.
const setNotifications = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const set = {};
    const body = req.body || {};
    if (body.events !== undefined) {
      if (!body.events || typeof body.events !== 'object' || Array.isArray(body.events)) return errorResponse(res, { statusCode: 400, message: 'events must be an object.' });
      const current = notifySwitches(await readSettings());
      for (const [key, v] of Object.entries(body.events)) {
        if (!EVENTS[key]) return errorResponse(res, { statusCode: 400, message: `Unknown notification "${str(key, 40)}".` });
        for (const sideKey of ['customer', 'staff']) {
          if (v?.[sideKey] === undefined) continue;
          if (typeof v[sideKey] !== 'boolean') return errorResponse(res, { statusCode: 400, message: 'Switches must be true or false.' });
          if (!EVENTS[key][sideKey]) return errorResponse(res, { statusCode: 400, message: `"${EVENTS[key].label}" has no ${sideKey === 'staff' ? 'admin' : 'customer'} message.` });
          current[key][sideKey] = v[sideKey];
        }
      }
      set.whatsappNotify = current;
    }
    if (body.recipients !== undefined) {
      if (!Array.isArray(body.recipients)) return errorResponse(res, { statusCode: 400, message: 'recipients must be a list.' });
      if (body.recipients.length > MAX_ADMINS) return errorResponse(res, { statusCode: 400, message: `Up to ${MAX_ADMINS} admin numbers.` });
      const list = [];
      for (const r of body.recipients) {
        const np = nepalMobile(r?.phone);
        if (!np) return errorResponse(res, { statusCode: 400, message: `"${str(r?.phone, 30)}" is not a Nepali mobile number (98XXXXXXXX).` });
        const phone = `+977${np}`;
        if (list.some((x) => x.phone === phone)) return errorResponse(res, { statusCode: 400, message: `${phone} is in the list twice.` });
        const alerts = Array.isArray(r.alerts) ? [...new Set(r.alerts.map(String))] : [];
        const bad = alerts.find((a) => !ADMIN_ALERTS.includes(a));
        if (bad) return errorResponse(res, { statusCode: 400, message: `Unknown alert "${str(bad, 40)}".` });
        list.push({ name: str(r.name, 60), phone, alerts });
      }
      set.whatsappAdminRecipients = list;
    }
    if (!Object.keys(set).length) return errorResponse(res, { statusCode: 400, message: 'Nothing to save.' });
    await Setting.findOneAndUpdate({}, { $set: set }, { upsert: true, setDefaultsOnInsert: true });
    return successResponse(res, { message: 'Notifications saved', data: await notificationsOut(await readSettings()) });
  } catch (error) { next(error); }
};

// GET /whatsapp/daily-report : yesterday's report as it would be sent
const getDailyReport = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const r = await buildDailyReport();
    return successResponse(res, { data: { ymd: r.ymd, rows: TEMPLATES.daily_report.vars.map((label, i) => ({ label, value: r.values[i] })) } });
  } catch (error) { next(error); }
};

// POST /whatsapp/daily-report/send : send yesterday's report now to the saved numbers
const sendDailyReportNow = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const r = await sendDailyReport({ force: true });
    if (r.status === 'sent') return successResponse(res, { message: `Daily report sent to ${r.sent} number(s).` });
    const why = r.status === 'off' ? (r.reason || 'Choose an approved template for the daily report in the Templates tab first.') : r.reason;
    return errorResponse(res, { statusCode: r.status === 'off' ? 400 : 502, message: `Not sent: ${why}` });
  } catch (error) { next(error); }
};

// ---------- 1. POST /whatsapp/send-message { phoneNumber, message } ----------
const sendMessage = async (req, res) => {
  const phone = toE164(req.body?.phoneNumber);
  const text = str(req.body?.message, 4096);
  if (!phone || !text) return errorResponse(res, { statusCode: 400, message: 'phoneNumber and message are required' });
  if (!account()) return errorResponse(res, { statusCode: 503, message: 'WhatsApp service disabled' });
  return errorResponse(res, { statusCode: 503, message: `WhatsApp service disabled: free-text replies are not available yet. ${NOT_YET}` });
};

// ---------- 2. GET /whatsapp/users?page&limit&status&search : conversations ----------
const getUsers = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const filter = {};
    const status = str(req.query.status, 20);
    if (status === 'unread') filter.unreadCount = trusted({ $gt: 0 });
    else if (status === 'opted_out') filter.optedOut = true;
    else if (['active', 'archived'].includes(status)) filter.status = status;
    const search = str(req.query.search, 60);
    if (search) {
      const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const digits = search.replace(/\D/g, '');
      // sanitizeFilter looks inside $or, so each operator object is marked trusted (both are escaped)
      filter.$or = [
        { name: trusted({ $regex: safe, $options: 'i' }) },
        ...(digits.length >= 3 ? [{ phoneNumber: trusted({ $regex: digits }) }] : []),
      ];
    }
    const [total, list] = await Promise.all([
      WhatsappAudience.countDocuments(filter),
      WhatsappAudience.find(filter).sort({ lastMessageAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ]);
    return res.status(200).json({ success: true, total, page, limit, data: list.map(audienceOut) });
  } catch (error) { next(error); }
};

// ---------- 3. GET /whatsapp/messages/:phoneNumber : one conversation ----------
const getMessages = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const phone = toE164(req.params.phoneNumber);
    if (!phone) return errorResponse(res, { statusCode: 400, message: 'Invalid phone number' });
    const audience = await WhatsappAudience.findOne({ phoneNumber: phone }).lean();
    if (!audience) return errorResponse(res, { statusCode: 404, message: 'No conversation with this number' });
    const list = await WhatsappMessage.find({ audience: audience._id }).sort({ createdAt: -1 }).limit(300).lean();
    return res.status(200).json({ success: true, messages: list.reverse().map(messageOut), audience: audienceOut(audience) });
  } catch (error) { next(error); }
};

// ---------- 4 + 5. AI assistants (provider feature, not documented yet) ----------
const getAssistants = (req, res) => res.status(200).json({ success: true, assistants: [], available: false, message: NOT_YET });
const assignAssistant = (req, res) => errorResponse(res, { statusCode: 503, message: `AI assistants are not available yet. ${NOT_YET}` });

// ---------- 6. Reminders: POST / GET / PATCH / DELETE /whatsapp/reminders ----------
const createReminder = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const { audienceId } = req.body || {};
    const title = str(req.body?.title, 150);
    const description = str(req.body?.description, 1000);
    const when = new Date(req.body?.reminderDate);
    if (!isId(audienceId)) return errorResponse(res, { statusCode: 400, message: 'audienceId is required' });
    if (!title) return errorResponse(res, { statusCode: 400, message: 'A title is required' });
    if (Number.isNaN(when.getTime())) return errorResponse(res, { statusCode: 400, message: 'reminderDate must be a date and time' });
    if (!(await WhatsappAudience.exists({ _id: audienceId }))) return errorResponse(res, { statusCode: 404, message: 'Conversation not found' });
    const r = await WhatsappReminder.create({ audience: audienceId, title, description, reminderDate: when, createdBy: req.user?._id });
    return res.status(201).json({ success: true, reminderId: String(r._id), reminder: reminderOut(r) });
  } catch (error) { next(error); }
};

// ?audienceId=  ?status=open|due|done (default open)
const getReminders = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const filter = {};
    if (req.query.audienceId) {
      if (!isId(req.query.audienceId)) return errorResponse(res, { statusCode: 400, message: 'Invalid audienceId' });
      filter.audience = req.query.audienceId;
    }
    const status = str(req.query.status, 10) || 'open';
    if (status === 'done') filter.done = true;
    else filter.done = false;
    if (status === 'due') filter.reminderDate = trusted({ $lte: new Date() });
    const list = await WhatsappReminder.find(filter).sort({ reminderDate: status === 'done' ? -1 : 1 }).limit(200)
      .populate('audience').lean();
    return res.status(200).json({ success: true, reminders: list.map(reminderOut) });
  } catch (error) { next(error); }
};

const updateReminder = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    if (!isId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'Reminder not found' });
    const done = req.body?.done === true;
    const r = await WhatsappReminder.findByIdAndUpdate(req.params.id, { $set: { done, doneAt: done ? new Date() : null } }, { new: true }).lean();
    if (!r) return errorResponse(res, { statusCode: 404, message: 'Reminder not found' });
    return res.status(200).json({ success: true, message: done ? 'Marked as done' : 'Reopened', reminder: reminderOut(r) });
  } catch (error) { next(error); }
};

const deleteReminder = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    if (!isId(req.params.id)) return errorResponse(res, { statusCode: 404, message: 'Reminder not found' });
    const gone = await WhatsappReminder.findByIdAndDelete(req.params.id);
    if (!gone) return errorResponse(res, { statusCode: 404, message: 'Reminder not found' });
    return successResponse(res, { message: 'Reminder deleted' });
  } catch (error) { next(error); }
};

// ---------- 7. GET /whatsapp/messages-summary ----------
const getSummary = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const since30 = new Date(Date.now() - 30 * DAY);
    const since7 = new Date(Date.now() - 7 * DAY);
    const [total, sent, received, unread, active, optedOut, dueReminders, failed7] = await Promise.all([
      WhatsappMessage.estimatedDocumentCount(),
      WhatsappMessage.countDocuments({ direction: 'out' }),
      WhatsappMessage.countDocuments({ direction: 'in' }),
      WhatsappMessage.countDocuments({ direction: 'in', readByStaff: false }),
      WhatsappAudience.countDocuments({ lastMessageAt: trusted({ $gte: since30 }) }),
      WhatsappAudience.countDocuments({ optedOut: true }),
      WhatsappReminder.countDocuments({ done: false, reminderDate: trusted({ $lte: new Date() }) }),
      WhatsappMessage.countDocuments({ direction: 'out', status: 'failed', createdAt: trusted({ $gte: since7 }) }),
    ]);
    return res.status(200).json({
      success: true,
      total_messages: total, sent_messages: sent, received_messages: received, unread_messages: unread,
      active_conversations: active, opted_out: optedOut, due_reminders: dueReminders, failed_last_7_days: failed7,
    });
  } catch (error) { next(error); }
};

// ---------- 8. POST /whatsapp/messages/mark-read { audienceId } ----------
const markRead = async (req, res, next) => {
  try {
    if (needDb(res)) return;
    const { audienceId } = req.body || {};
    if (!isId(audienceId)) return errorResponse(res, { statusCode: 400, message: 'audienceId is required' });
    const a = await WhatsappAudience.findByIdAndUpdate(audienceId, { $set: { unreadCount: 0 } });
    if (!a) return errorResponse(res, { statusCode: 404, message: 'Conversation not found' });
    await WhatsappMessage.updateMany({ audience: audienceId, direction: 'in', readByStaff: false }, { $set: { readByStaff: true } });
    return successResponse(res, { message: 'Messages marked as read' });
  } catch (error) { next(error); }
};

// ---------- Public webhook: POST /webhooks/whatapps (also /webhooks/whatsapp) ----------
// The provider calls this for incoming messages. If WHATSAPP_WEBHOOK_TOKEN is set, the URL given
// to the provider must end with ?token=<that value> (or send it as an X-Webhook-Token header);
// anything else is refused, so nobody can put fake messages in the inbox.
const tokenOk = (req) => {
  const wanted = process.env.WHATSAPP_WEBHOOK_TOKEN;
  if (!wanted) return true;
  const given = String(req.query.token || req.get('x-webhook-token') || '');
  const a = Buffer.from(given);
  const b = Buffer.from(wanted);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const STOP_WORDS = /^(stop|unsubscribe|stop all|opt out|रोक्नुहोस्|बन्द गर्नुहोस्)$/i;
const START_WORDS = /^(start|subscribe|unstop)$/i;
const DELIVERY = ['sent', 'delivered', 'read', 'failed'];

const textOf = (m) => {
  if (typeof m === 'string') return m;
  if (m && typeof m === 'object') return String(m.text?.body || m.text || m.body || m.caption || m.title || m.payload || '');
  return '';
};

// One event from the provider. Returns its result ({ status: ... })
const handleEvent = async (e) => {
  if (!e || typeof e !== 'object') return { status: 'ignored', reason: 'not_an_object' };
  const appId = account()?.appId || process.env.AAKASH_WA_APP_ID || process.env.WHATAPPS_APP_ID;
  if (appId && e.app_id && String(e.app_id) !== appId) return { status: 'ignored', reason: 'other_app' };
  const messageId = typeof e.message_id === 'string' ? e.message_id.slice(0, 200) : '';

  // Delivery status for a message we sent
  const status = String(e.status || '').toLowerCase();
  if (e.context !== 'received' && messageId && DELIVERY.includes(status)) {
    // Matched by message ID, or by the campaign ID the gateway gave when we sent it
    const campaignId = str(e.campaign_id, 100);
    const r = await WhatsappMessage.updateOne(
      { direction: 'out', $or: [{ messageId }, ...(campaignId ? [{ campaignId }] : [])] },
      { $set: { status, error: str(e.error || e.reason, 300) } },
    );
    return { status: r.matchedCount ? 'ok' : 'ignored', reason: r.matchedCount ? undefined : 'unknown_message' };
  }

  if (e.context !== 'received') return { status: 'ignored', reason: 'not_inbound_message' };
  const from = toE164(e.from);
  const text = textOf(e.message).trim().slice(0, 4096);
  if (!from) return { status: 'ignored', reason: 'invalid_sender' };
  if (messageId && await WhatsappMessage.exists({ messageId })) return { status: 'duplicate' };

  const audience = await audienceFor(from, str(e.name || e.profile_name || e.contact_name, 120));
  const ts = Number(e.timestamp);
  const raw = JSON.stringify(e);
  try {
    await WhatsappMessage.create({
      audience: audience._id, direction: 'in', messageId: messageId || undefined,
      appId: str(e.app_id, 100), payloadJson: raw.length <= 8000 ? raw : JSON.stringify({ truncated: true, size: raw.length }),
      messageType: str(e.message_type || e.type, 30) || 'text', message: text || '(message without text)',
      source: from, destination: str(e.to || process.env.WHATSAPP_SOURCE_PHONE_NUMBER, 30), status: 'received',
      providerTimestamp: ts > 0 ? new Date(ts * (ts < 1e12 ? 1000 : 1)) : null,
    });
  } catch (err) {
    if (err.code === 11000) return { status: 'duplicate' }; // the same delivery arriving twice at once
    throw err;
  }

  const set = { lastMessageAt: new Date(), lastInboundAt: new Date(), lastMessage: (text || '(message without text)').slice(0, 300), status: 'active' };
  if (e.app_id) set.appId = str(e.app_id, 100);
  if (STOP_WORDS.test(text)) Object.assign(set, { optedOut: true, optedOutAt: new Date() });
  else if (START_WORDS.test(text)) Object.assign(set, { optedOut: false, optedOutAt: null });
  await WhatsappAudience.updateOne({ _id: audience._id }, { $set: set, $inc: { unreadCount: 1 } });
  // No live connection here (serverless): "delivered_to_admins" is the number of staff accounts
  // whose inbox shows the message on its next refresh
  const delivered = await User.countDocuments({ role: trusted({ $in: ['admin', 'superadmin'] }), isActive: trusted({ $ne: false }) });
  return { status: 'ok', delivered_to_admins: delivered };
};

const receiveWebhook = async (req, res) => {
  if (!tokenOk(req)) return res.status(401).json({ status: 'unauthorized' });
  if (!dbReady()) return res.status(503).json({ status: 'unavailable' }); // the provider retries later
  try {
    const body = req.body;
    const events = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [body];
    const results = [];
    for (const e of events.slice(0, 50)) results.push(await handleEvent(e)); // in order: keeps the conversation order
    if (results.length === 1) return res.status(200).json(results[0]);
    return res.status(200).json({ status: 'ok', results });
  } catch (err) {
    console.error('[WhatsApp webhook]', err.message);
    return res.status(500).json({ status: 'error' }); // the provider retries
  }
};

module.exports = {
  getStatus, getNotifications, setNotifications, getDailyReport, sendDailyReportNow, sendMessage, getUsers, getMessages, getAssistants, assignAssistant,
  createReminder, getReminders, updateReminder, deleteReminder, getSummary, markRead, receiveWebhook,
};
