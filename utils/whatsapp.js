// Automatic WhatsApp messages through the AakashTel (Aakash Dial) gateway.
// Docs: https://developers.aakashdial.com/docs/whatsapp/intro
//
// Each message is a Meta-approved template sent as a one-recipient campaign
// (POST /whatsapp/api/v2/campaigns). Each message uses the template chosen in
// Admin > WhatsApp > Templates, or else the ID in .env / Vercel, so each one can be switched on
// when Meta approves it:
//
//   key                      env variable                  variables, in this order ({{1}}, {{2}} ...)
//   appointment_confirmed    AAKASH_WA_TEMPLATE_ID         name, branch, date, time slot, branch phone
//   appointment_rescheduled  AAKASH_WA_TPL_RESCHEDULED     name, branch, new date, new time
//   appointment_cancelled    AAKASH_WA_TPL_CANCELLED       name, date, time, phone
//   appointment_reminder     AAKASH_WA_TPL_REMINDER        name, branch, time, map link
//   visit_thank_you          AAKASH_WA_TPL_THANK_YOU       name, review or feedback link
//   enquiry_received         AAKASH_WA_TPL_ENQUIRY         name
//   staff_new_booking        AAKASH_WA_TPL_STAFF_BOOKING   customer name, phone, branch, date, time
//   staff_appointment_update AAKASH_WA_TPL_STAFF_UPDATE    what changed, customer name, phone, branch, date, time, changed by
//
// Which messages go out, to customers and to admins, and which admin numbers get which alert, is set
// in Admin > WhatsApp > Notifications (settings: whatsappNotify and whatsappAdminRecipients).
//
// Also needed: AAKASH_WA_API_KEY and AAKASH_WA_APP_ID. WHATSAPP_ENABLED=false turns everything off.
// Every message is logged (models/WhatsappMessage) and shows in the admin WhatsApp inbox.
// A WhatsApp problem never affects the booking or enquiry itself.
const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const Branch = require('../models/Branch');
const WhatsappAudience = require('../models/WhatsappAudience');
const WhatsappMessage = require('../models/WhatsappMessage');
const memoryStore = require('./memoryStore');

const DEFAULT_GATEWAY = 'https://gateway.setbots.com';
const SITE_URL = (process.env.PUBLIC_SITE_URL || 'https://www.kuberagoldexchange.com').replace(/\/+$/, '');

// vars: what the website puts in {{1}}, {{2}} ... in this order. A template used for the message
// must have exactly this many variables.
const TEMPLATES = {
  appointment_confirmed: { env: 'AAKASH_WA_TEMPLATE_ID', label: 'Appointment confirmed', to: 'customer', vars: ['Customer name', 'Branch', 'Date', 'Time slot', 'Our phone number'] },
  appointment_rescheduled: { env: 'AAKASH_WA_TPL_RESCHEDULED', label: 'Appointment rescheduled', to: 'customer', vars: ['Customer name', 'Branch', 'New date', 'New time slot'] },
  appointment_cancelled: { env: 'AAKASH_WA_TPL_CANCELLED', label: 'Appointment cancelled', to: 'customer', vars: ['Customer name', 'Date', 'Time slot', 'Our phone number'] },
  appointment_reminder: { env: 'AAKASH_WA_TPL_REMINDER', label: 'Appointment reminder (morning of the visit)', to: 'customer', vars: ['Customer name', 'Branch', 'Time slot', 'Map link'] },
  visit_thank_you: { env: 'AAKASH_WA_TPL_THANK_YOU', label: 'Thank you after a completed visit', to: 'customer', vars: ['Customer name', 'Review or feedback link'] },
  enquiry_received: { env: 'AAKASH_WA_TPL_ENQUIRY', label: 'Enquiry received', to: 'customer', vars: ['Customer name'] },
  staff_new_booking: { env: 'AAKASH_WA_TPL_STAFF_BOOKING', label: 'Staff alert: new booking or enquiry', to: 'staff', vars: ['Customer name', 'Customer phone', 'Branch', 'Date', 'Time slot'] },
  staff_appointment_update: { env: 'AAKASH_WA_TPL_STAFF_UPDATE', label: 'Staff alert: appointment moved, cancelled or completed', to: 'staff', vars: ['What changed', 'Customer name', 'Customer phone', 'Branch', 'Date', 'Time slot', 'Changed by'] },
  daily_report: {
    env: 'AAKASH_WA_TPL_DAILY_REPORT', label: 'Daily report for the director and admins (8:00 AM)', to: 'staff',
    vars: ['Date', 'Website visitors', 'New enquiries', 'New appointments', 'Answered so far', 'Enquiries waiting for a reply', 'WhatsApp chats waiting for a reply', 'WhatsApp messages received', 'WhatsApp messages sent', 'WhatsApp messages failed', 'Visits completed', 'Did not come', 'Appointments today'],
  },
};

// The moments a message can go out. customer / staff: the template each side uses (null: none).
// on: what happens when nothing has been saved in Admin > WhatsApp > Notifications.
const EVENTS = {
  booking_web: { label: 'Appointment booked on the website', customer: 'appointment_confirmed', staff: 'staff_new_booking', on: { customer: true, staff: true } },
  booking_staff: { label: 'Appointment added by staff in the admin panel', customer: 'appointment_confirmed', staff: 'staff_new_booking', on: { customer: true, staff: false } },
  enquiry: { label: 'Enquiry from the contact form', customer: 'enquiry_received', staff: 'staff_new_booking', on: { customer: true, staff: true } },
  rescheduled: { label: 'Appointment moved to a new date, time or branch', customer: 'appointment_rescheduled', staff: 'staff_appointment_update', on: { customer: true, staff: false } },
  cancelled: { label: 'Appointment cancelled', customer: 'appointment_cancelled', staff: 'staff_appointment_update', on: { customer: true, staff: false } },
  completed: { label: 'Visit marked completed', customer: 'visit_thank_you', staff: 'staff_appointment_update', on: { customer: true, staff: false } },
  reminder: { label: 'Reminder on the morning of the visit', customer: 'appointment_reminder', staff: null, on: { customer: true, staff: false } },
  daily_report: { label: 'Daily report at 8:00 AM', customer: null, staff: 'daily_report', on: { customer: false, staff: true } },
};
// Alerts an admin number can choose: every event with a staff template
const ADMIN_ALERTS = Object.keys(EVENTS).filter((k) => EVENTS[k].staff);

// Saved switches merged over the defaults: { booking_web: { customer: true, staff: true }, ... }
const notifySwitches = (s = {}) => {
  const saved = s.whatsappNotify || {};
  return Object.fromEntries(Object.entries(EVENTS).map(([k, e]) => [k, Object.fromEntries(['customer', 'staff'].map((side) => [
    side, Boolean(e[side]) && (typeof saved[k]?.[side] === 'boolean' ? saved[k][side] : e.on[side]),
  ]))]));
};
// The admin numbers and the alerts each one gets. Before they are saved in the Notifications tab,
// the older lists count: staff alert numbers (new bookings and enquiries) and daily report numbers.
const adminRecipients = (s = {}) => {
  if (Array.isArray(s.whatsappAdminRecipients)) return s.whatsappAdminRecipients.map((r) => ({ name: r.name || '', phone: r.phone, alerts: [...(r.alerts || [])] }));
  const list = [];
  const add = (phone, alerts) => {
    const found = list.find((r) => r.phone === phone);
    if (found) found.alerts.push(...alerts); else list.push({ name: '', phone, alerts: [...alerts] });
  };
  (s.whatsappStaffNumbers || []).forEach((p) => add(p, ['booking_web', 'enquiry']));
  (s.whatsappSummaryNumbers || []).forEach((p) => add(p, ['daily_report']));
  return list;
};
const adminNumbersFor = (s, event) => adminRecipients(s).filter((r) => r.alerts.includes(event)).map((r) => r.phone).slice(0, 10);

const dbReady = () => mongoose.connection.readyState === 1;
// sanitizeFilter is on (server.js): operators built here, never from user input, are marked trusted
const trusted = (obj) => mongoose.trusted(obj);
const gateway = () => (process.env.WHATSAPP_SERVICE_PROVIDER_BASE_URL || DEFAULT_GATEWAY).replace(/\/+$/, '');

// Keys and app ID, or null when WhatsApp is off
const account = () => {
  // Names from the WhatsApp module docs (WHATAPPS_APP_KEY / WHATAPPS_APP_ID) work too
  const env = process.env;
  const key = env.AAKASH_WA_API_KEY || env.WHATAPPS_APP_KEY;
  const appId = env.AAKASH_WA_APP_ID || env.WHATAPPS_APP_ID;
  if (String(env.WHATSAPP_ENABLED).toLowerCase() === 'false') return null;
  return key && appId ? { key, appId } : null;
};
// The template each automatic message uses: chosen in Admin > WhatsApp > Templates (saved in
// settings), otherwise the .env / Vercel setting. 0 in settings means "off" even if .env has one.
const templateChoice = async (name) => {
  const saved = dbReady() ? (await Setting.findOne().select('whatsappTemplateIds').lean())?.whatsappTemplateIds || {} : {};
  if (Object.prototype.hasOwnProperty.call(saved, name)) {
    const id = Number(saved[name]);
    return { id: id > 0 ? id : null, source: 'admin' };
  }
  const id = Number(process.env[TEMPLATES[name]?.env]);
  return { id: id > 0 ? id : null, source: id > 0 ? 'env' : '' };
};
const templateId = async (name) => (await templateChoice(name)).id;
// Which templates are ready to send (for the admin page)
const templateStatus = async () => {
  const on = Boolean(account());
  return Promise.all(Object.entries(TEMPLATES).map(async ([key, t]) => {
    const { id, source } = await templateChoice(key);
    return { key, label: t.label, to: t.to, env: t.env, vars: t.vars, templateId: id, source, ready: on && Boolean(id) };
  }));
};

// One call to the gateway. The key goes in Authorization as it is (with "Bearer " the gateway
// answers 401). Answers { ok, status, body, message } and never throws for HTTP errors.
const gw = async (method, path, { query = {}, body, timeout = 15000, fetchImpl = fetch } = {}) => {
  const acc = account();
  if (!acc) return { ok: false, status: 0, body: {}, message: 'WhatsApp is not set up (API key and App ID).' };
  const q = new URLSearchParams({ app_id: acc.appId });
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  let res;
  try {
    res = await fetchImpl(`${gateway()}/whatsapp/api/v2/${path}?${q}`, {
      method,
      headers: { Authorization: acc.key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (err) {
    return { ok: false, status: 0, body: {}, message: `Could not reach the WhatsApp gateway (${err.name === 'TimeoutError' ? 'timed out' : err.message}).` };
  }
  const data = await res.json().catch(() => ({}));
  const e = data?.error;
  const details = Array.isArray(e?.details) ? e.details.map((d) => d.message).join('; ') : '';
  const message = details || (typeof e === 'string' ? e : e?.message) || data?.message || data?.data?.message || `Gateway answered ${res.status}`;
  const ok = res.ok && data?.success !== false && data?.data?.status !== 'error';
  return { ok, status: res.status, body: data, message: String(message).slice(0, 300) };
};

// Nepali mobile numbers only (98xxxxxxxx / 97xxxxxxxx / 96xxxxxxxx), with or without 977 in front
const nepalMobile = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^(00)?977/, '');
  return /^9[678]\d{8}$/.test(digits) ? digits : null;
};
// Any number as stored in the inbox: +977XXXXXXXXXX for Nepali mobiles, otherwise +digits
const toE164 = (phone) => {
  const np = nepalMobile(phone);
  if (np) return `+977${np}`;
  const digits = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
};

// 2026-12-06 -> "Sunday, 6 December 2026"
const prettyDate = (ymd) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? ymd
    : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const settings = async () => (dbReady()
  ? (await Setting.findOne().select('+whatsappStaffNumbers +whatsappSummaryNumbers +whatsappAdminRecipients +whatsappNotify').lean()) || {}
  : memoryStore.settings || {});
const contactNumber = async () => {
  const s = await settings();
  return s.contactMobile || s.contactPhone || '';
};
const branchInfo = async (name) => {
  if (!dbReady() || !name) return {};
  return (await Branch.findOne({ name: String(name) }).select('phone mobile mapUrl address').lean()) || {};
};

// The conversation for a number, created when needed
const audienceFor = async (phoneE164, name = '') => {
  const found = await WhatsappAudience.findOne({ phoneNumber: phoneE164 });
  if (found) {
    if (name && !found.name) { found.name = String(name).slice(0, 120); await found.save(); }
    return found;
  }
  try {
    return await WhatsappAudience.create({ phoneNumber: phoneE164, name: String(name || '').slice(0, 120) });
  } catch (err) {
    if (err.code === 11000) return WhatsappAudience.findOne({ phoneNumber: phoneE164 }); // created at the same moment
    throw err;
  }
};

// Readable copy of what was sent, for the inbox (the real wording lives in the approved template)
const preview = (name, values) => `[${TEMPLATES[name]?.label || name}] ${values.filter(Boolean).join(' · ')}`.slice(0, 4096);

// Sends one template message. Returns { status: 'sent' | 'off' | 'skipped' | 'failed', reason? }
const sendTemplate = async (name, phone, values, { recipientName = '', inquiryId = null, fetchImpl = fetch } = {}) => {
  const acc = account();
  const id = acc ? await templateId(name) : null;
  if (!acc || !id) return { status: 'off' };
  const np = nepalMobile(phone);
  if (!np) return { status: 'skipped', reason: 'Not a Nepali mobile number' };
  const e164 = `+977${np}`;

  // Staff alerts land in their own conversation per staff number, named so it stands out in the inbox
  const audience = dbReady() ? await audienceFor(e164, TEMPLATES[name].to === 'customer' ? recipientName : 'Staff alerts') : null;
  // Our record of the message. A problem saving it never changes the result of the send itself
  // (a reminder that went out must not be sent again because its log entry failed)
  const log = async (status, extra = {}) => {
    if (!audience) return;
    const text = preview(name, values);
    try {
      await WhatsappMessage.create({
        audience: audience._id, direction: 'out', messageType: 'template', template: name, message: text,
        destination: e164, source: process.env.WHATSAPP_SOURCE_PHONE_NUMBER || '', status, inquiry: inquiryId, ...extra,
      });
      await WhatsappAudience.updateOne({ _id: audience._id }, { $set: { lastMessageAt: new Date(), lastMessage: text.slice(0, 300) } });
    } catch (err) {
      console.error('[WhatsApp] Could not log message:', err.message);
    }
  };

  if (TEMPLATES[name].to === 'customer' && audience?.optedOut) {
    await log('skipped', { error: 'Customer replied STOP' });
    return { status: 'skipped', reason: 'Customer opted out (STOP)' };
  }

  const body = campaignBody({
    name: `${name} ${String(inquiryId || '').slice(-8)} ${new Date().toISOString().slice(0, 16)}`,
    numbers: [np], templateId: id, values,
  });
  const r = await gw('POST', 'campaigns', { body, timeout: 8000, fetchImpl });
  if (!r.ok) {
    const reason = `${r.status} ${r.message}`.trim();
    await log('failed', { error: reason.slice(0, 300), campaignName: body.name });
    return { status: 'failed', reason };
  }
  const ref = campaignRef(r.body);
  await log('queued', { campaignId: ref, campaignName: body.name });
  return { status: 'sent' };
};

// The campaign request (docs: "Create a new campaign"). No start_date_time: the gateway refuses
// null ("must be a string") and sends at once without it, like the docs' examples.
const campaignBody = ({ name, numbers, templateId: id, values = [] }) => ({
  name: String(name).replace(/\s+/g, ' ').trim().slice(0, 120),
  recipients: numbers.map((np) => ({ country_code: '977', phone_number: np })),
  template_id: Number(id),
  ...(values.length ? { message: [{ type: 'body', parameters: values.map((v) => ({ type: 'text', text: String(v || '-').slice(0, 200) })) }] } : {}),
  timezone: 'Asia/Kathmandu',
});
// The campaign ID in the gateway's answer, when it gives one (the delivery logs are also matched
// by campaign name, see syncDeliveryStatus)
const campaignRef = (body) => {
  const d = body?.data;
  const ref = d?.campaign_id ?? d?.campaign?.id ?? d?.id ?? (Array.isArray(d) ? d[0]?.campaign_id ?? d[0]?.id : undefined) ?? body?.campaign_id ?? body?.id;
  return ref === undefined || ref === null ? '' : String(ref).slice(0, 100);
};

// Staff sending an approved template from the admin page to up to 50 numbers at once.
// templateText: the template's body, to show the message with its values in the inbox.
const sendCampaign = async ({ templateId: id, templateName = '', templateText = '', numbers, values = [], userId = null }) => {
  const list = [...new Set(numbers.map(nepalMobile).filter(Boolean))];
  if (!list.length) return { ok: false, message: 'No Nepali mobile numbers to send to.' };
  // People who replied STOP are left out
  const optedOut = dbReady()
    ? new Set((await WhatsappAudience.find({ phoneNumber: trusted({ $in: list.map((n) => `+977${n}`) }), optedOut: true }).select('phoneNumber').lean()).map((a) => a.phoneNumber))
    : new Set();
  const send = list.filter((n) => !optedOut.has(`+977${n}`));
  if (!send.length) return { ok: false, message: 'Everyone on the list has replied STOP.' };
  const request = campaignBody({ name: `admin ${templateName || id} ${new Date().toISOString().slice(0, 16)}`, numbers: send, templateId: id, values });
  const r = await gw('POST', 'campaigns', { body: request });
  const ref = r.ok ? campaignRef(r.body) : '';
  const text = (templateText ? values.reduce((t, v, i) => t.split(`{{${i + 1}}}`).join(String(v)), templateText) : `[${templateName || `Template ${id}`}] ${values.join(' · ')}`).slice(0, 4096);
  if (dbReady()) {
    for (const n of send) {
      try {
        const audience = await audienceFor(`+977${n}`);
        await WhatsappMessage.create({
          audience: audience._id, direction: 'out', messageType: 'template', template: templateName || String(id), message: text,
          destination: `+977${n}`, source: process.env.WHATSAPP_SOURCE_PHONE_NUMBER || '', status: r.ok ? 'queued' : 'failed',
          error: r.ok ? '' : r.message, campaignId: ref, campaignName: request.name, sentBy: userId,
        });
        await WhatsappAudience.updateOne({ _id: audience._id }, { $set: { lastMessageAt: new Date(), lastMessage: text.slice(0, 300) } });
      } catch (err) {
        console.error('[WhatsApp] Could not log message:', err.message);
      }
    }
  }
  return r.ok
    ? { ok: true, campaignId: ref, sent: send.length, skipped: list.length - send.length }
    : { ok: false, message: r.message, status: r.status };
};

// Delivery status from the gateway's delivery logs (docs: "Get message delivery logs"), copied
// onto our messages by campaign ID and number. No webhook needed. Looks at the last few days.
const LOG_STATUS = { pending: 'queued', drafted: 'queued', queued: 'queued', processing: 'queued', delivered: 'delivered', failed: 'failed', refunded: 'failed' };
const syncDeliveryStatus = async ({ days = 3, pages = 3 } = {}) => {
  if (!dbReady() || !account()) return { status: 'off', updated: 0 };
  const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  let updated = 0;
  let checked = 0;
  for (let page = 1; page <= pages; page++) {
    const r = await gw('GET', 'campaigns/logs', { query: { from, page, limit: 100 } });
    if (!r.ok) return { status: 'failed', updated, reason: r.message };
    const rows = r.body?.data?.results || [];
    for (const l of rows) {
      let status = LOG_STATUS[l.status_label];
      // WhatsApp's own report inside the log: whether the customer has read it, and why one failed
      const report = l.response?.entry?.[0]?.changes?.[0]?.value?.statuses?.[0] || {};
      if (status === 'delivered' && report.status === 'read') status = 'read';
      const why = report.errors?.[0];
      const to = toE164(`${l.country_code || '977'}${l.recipient_number || ''}`);
      // Our messages start as queued, so only a final answer (delivered / read / failed) changes anything
      if (!status || status === 'queued' || !to || (!l.campaign_id && !l.campaign_name)) continue;
      checked++;
      const error = status === 'failed'
        ? String((why && `${why.error_data?.details || why.title || why.message} (WhatsApp ${why.code})`) || l.response?.message || l.response?.error || 'Not delivered').slice(0, 300)
        : '';
      const ours = [];
      if (l.campaign_id) ours.push({ campaignId: String(l.campaign_id) });
      if (l.campaign_name) ours.push({ campaignId: '', campaignName: String(l.campaign_name) });
      const u = await WhatsappMessage.updateMany(
        { direction: 'out', destination: to, $or: trusted(ours), status: trusted({ $nin: status === 'read' ? ['read'] : [status, 'read'] }) },
        { $set: { status, error, ...(l.campaign_id ? { campaignId: String(l.campaign_id) } : {}) } },
      );
      updated += u.modifiedCount || 0;
    }
    if (rows.length < 100 || page >= (r.body?.data?.last_page || 1)) break;
  }
  return { status: 'done', updated, checked };
};

// Never lets a WhatsApp problem reach the caller
const safely = async (label, work) => {
  try {
    const result = await work();
    if (result?.status === 'failed') console.error(`[WhatsApp] ${label} not sent:`, result.reason);
    return result;
  } catch (err) {
    console.error(`[WhatsApp] ${label} not sent:`, err.message);
    return { status: 'failed', reason: err.message };
  }
};
const plain = (doc) => (doc?.toObject ? doc.toObject() : doc || {});

// ---- Customer messages ----

// Right after a booking (website or staff)
const sendAppointmentConfirmation = async (booking, opts = {}) => sendTemplate('appointment_confirmed', booking.phone, [
  booking.customerName, booking.branch, prettyDate(booking.appointmentDate), booking.appointmentTimeSlot, await contactNumber(),
], { recipientName: booking.customerName, inquiryId: booking._id, ...opts });

// Is this side of this event switched on in the Notifications tab?
const isOn = async (event, side) => notifySwitches(await settings())[event]?.[side] === true;

const notifyBooking = (booking, event = 'booking_web') => safely('Confirmation', async () => (
  (await isOn(event, 'customer')) ? sendAppointmentConfirmation(plain(booking)) : { status: 'off' }
));

// After the contact form (not a booking)
const notifyEnquiry = (inquiry) => safely('Enquiry receipt', async () => {
  if (!(await isOn('enquiry', 'customer'))) return { status: 'off' };
  const i = plain(inquiry);
  return sendTemplate('enquiry_received', i.phone, [i.customerName], { recipientName: i.customerName, inquiryId: i._id });
});

// ---- Staff alerts ----

// One message to each admin number that chose this alert in the Notifications tab
const alertAdmins = (event, values, inquiryId = null) => safely('Staff alert', async () => {
  const name = EVENTS[event]?.staff;
  if (!name || !account() || !(await templateId(name))) return { status: 'off' };
  const s = await settings();
  if (!notifySwitches(s)[event].staff) return { status: 'off' };
  const numbers = adminNumbersFor(s, event);
  if (!numbers.length) return { status: 'off', reason: 'No admin numbers for this alert' };
  const results = await Promise.all(numbers.map((n) => sendTemplate(name, n, values, { inquiryId }).catch((e) => ({ status: 'failed', reason: e.message }))));
  return { status: results.some((r) => r.status === 'sent') ? 'sent' : 'skipped', sent: results.filter((r) => r.status === 'sent').length };
});

// New booking or enquiry
const notifyStaff = (inquiry, event) => {
  const i = plain(inquiry);
  const values = [i.customerName, i.phone, i.branch || '-', i.appointmentDate ? prettyDate(i.appointmentDate) : 'Enquiry', i.appointmentTimeSlot || '-'];
  return alertAdmins(event || (i.appointmentDate ? 'booking_web' : 'enquiry'), values, i._id);
};

// New website booking or enquiry: the customer's message and the admin alert together
const notifyNewSubmission = (inquiry) => {
  const event = plain(inquiry).appointmentDate ? 'booking_web' : 'enquiry';
  return Promise.all([event === 'booking_web' ? notifyBooking(inquiry, event) : notifyEnquiry(inquiry), notifyStaff(inquiry, event)]);
};
// Staff booked an appointment for a phone or walk-in customer
const notifyStaffBooking = (inquiry) => Promise.all([notifyBooking(inquiry, 'booking_staff'), notifyStaff(inquiry, 'booking_staff')]);

// Staff changed an appointment: rescheduled, cancelled or completed. changedBy: the staff member's name
const CHANGE_WORDS = { rescheduled: 'Moved', cancelled: 'Cancelled', completed: 'Visit completed' };
const notifyAppointmentUpdate = async (before, after, changedBy = '') => {
  const b = plain(before);
  const a = plain(after);
  if (!a.appointmentDate) return [{ status: 'skipped' }];
  const moved = b.appointmentDate !== a.appointmentDate || b.appointmentTimeSlot !== a.appointmentTimeSlot || b.branch !== a.branch;
  let event = null;
  if (a.status === 'cancelled' && b.status !== 'cancelled') event = 'cancelled';
  else if (a.status === 'completed' && b.status !== 'completed') event = 'completed';
  else if (moved && a.status !== 'cancelled') event = 'rescheduled';
  if (!event) return [{ status: 'skipped' }];

  const customer = safely('Appointment update', async () => {
    if (!(await isOn(event, 'customer'))) return { status: 'off' };
    const opts = { recipientName: a.customerName, inquiryId: a._id };
    if (event === 'cancelled') return sendTemplate('appointment_cancelled', a.phone, [a.customerName, prettyDate(a.appointmentDate), a.appointmentTimeSlot, await contactNumber()], opts);
    if (event === 'completed') {
      const s = await settings();
      return sendTemplate('visit_thank_you', a.phone, [a.customerName, s.business?.googleReviewUrl || `${SITE_URL}/contact`], opts);
    }
    return sendTemplate('appointment_rescheduled', a.phone, [a.customerName, a.branch, prettyDate(a.appointmentDate), a.appointmentTimeSlot], opts);
  });
  const staff = alertAdmins(event, [
    event === 'rescheduled' ? `Moved from ${prettyDate(b.appointmentDate)} ${b.appointmentTimeSlot || ''}`.trim() : CHANGE_WORDS[event],
    a.customerName, a.phone, a.branch || '-', prettyDate(a.appointmentDate), a.appointmentTimeSlot || '-', changedBy || 'Staff',
  ], a._id);
  return Promise.all([customer, staff]);
};

// The morning of the visit (daily timer, see sendAppointmentReminders)
const sendReminder = async (appt) => {
  const branch = await branchInfo(appt.branch);
  const map = branch.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`Kubera Gold Exchange ${branch.address || appt.branch}`)}`;
  return sendTemplate('appointment_reminder', appt.phone, [appt.customerName, appt.branch, appt.appointmentTimeSlot, map],
    { recipientName: appt.customerName, inquiryId: appt._id });
};

// ---- Daily reminders ----
// Today's open appointments (Nepal date) that have not had their reminder. Called by the
// morning timer; at most 40 a run, 5 at a time, so it fits the serverless time limit.
const sendAppointmentReminders = async () => {
  if (!dbReady() || !account() || !(await templateId('appointment_reminder')) || !(await isOn('reminder', 'customer'))) return { status: 'off', sent: 0 };
  const Inquiry = require('../models/Inquiry');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
  const due = await Inquiry.find({ appointmentDate: today, status: trusted({ $in: ['pending', 'confirmed'] }), whatsappReminderSentAt: null })
    .select('customerName phone branch appointmentDate appointmentTimeSlot').limit(40).lean();
  let sent = 0;
  for (let i = 0; i < due.length; i += 5) {
    const batch = due.slice(i, i + 5);
    const results = await Promise.all(batch.map((a) => safely('Reminder', () => sendReminder(a))));
    const done = batch.filter((_, k) => ['sent', 'skipped'].includes(results[k]?.status)).map((a) => a._id);
    if (done.length) await Inquiry.updateMany({ _id: trusted({ $in: done }) }, { $set: { whatsappReminderSentAt: new Date() } });
    sent += results.filter((r) => r?.status === 'sent').length;
  }
  return { status: 'done', sent, due: due.length };
};

// ---- Daily report for the director and admins ----
// The numbers for one Nepal day (default yesterday), in the order of TEMPLATES.daily_report.vars.
// Website numbers come from the email summary; the rest are counted here.
const NPT = '+05:45';
const nepalYmd = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(d);
const shiftYmd = (ymd, days) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const buildDailyReport = async (ymd = shiftYmd(nepalYmd(), -1)) => {
  const Inquiry = require('../models/Inquiry');
  const { buildDailySummary } = require('./emailNotify');
  const from = new Date(`${ymd}T00:00:00${NPT}`);
  const to = new Date(`${shiftYmd(ymd, 1)}T00:00:00${NPT}`);
  const inDay = trusted({ $gte: from, $lt: to });
  const [d, newOnes, waitingEnquiries, waitingChats, received, sent, failed] = await Promise.all([
    buildDailySummary(ymd),
    Inquiry.find({ createdAt: inDay }).select('status').lean(),
    Inquiry.countDocuments({ status: 'pending' }),
    WhatsappAudience.countDocuments({ unreadCount: trusted({ $gt: 0 }) }),
    WhatsappMessage.countDocuments({ direction: 'in', createdAt: inDay }),
    WhatsappMessage.countDocuments({ direction: 'out', createdAt: inDay, status: trusted({ $in: ['queued', 'sent', 'delivered', 'read'] }) }),
    WhatsappMessage.countDocuments({ direction: 'out', createdAt: inDay, status: 'failed' }),
  ]);
  const answered = newOnes.filter((i) => i.status !== 'pending').length;
  const values = [
    prettyDate(ymd), d.traffic?.visitors || 0, d.enquiries, d.bookings.total, `${answered} of ${newOnes.length}`,
    waitingEnquiries, waitingChats, received, sent, failed, d.visits.completed, d.visits.noShow, d.todayAppts.length,
  ].map(String);
  return { ymd, values };
};

// Sends the report to the numbers saved in Admin > WhatsApp. Once per Nepal day from the
// morning timer; "Send now" (force) sends again. Returns { status, sent?, reason? }.
const sendDailyReport = async ({ force = false } = {}) => {
  if (!dbReady() || !account() || !(await templateId('daily_report'))) return { status: 'off' };
  const s = await settings();
  if (!notifySwitches(s).daily_report.staff) return { status: 'off', reason: 'The daily report is switched off in the Notifications tab' };
  const numbers = adminNumbersFor(s, 'daily_report');
  if (!numbers.length) return { status: 'off', reason: 'No numbers for the daily report' };
  if (!force) {
    const already = await WhatsappMessage.exists({
      template: 'daily_report', direction: 'out', status: trusted({ $ne: 'failed' }), createdAt: trusted({ $gte: new Date(`${nepalYmd()}T00:00:00${NPT}`) }),
    });
    if (already) return { status: 'already sent today' };
  }
  const { values } = await buildDailyReport();
  const results = await Promise.all(numbers.map((n) => safely('Daily report', () => sendTemplate('daily_report', n, values))));
  const sent = results.filter((r) => r?.status === 'sent').length;
  return sent ? { status: 'sent', sent } : { status: 'failed', reason: results.find((r) => r?.reason)?.reason || 'Not sent' };
};

module.exports = {
  buildDailyReport, sendDailyReport,
  TEMPLATES, EVENTS, ADMIN_ALERTS, notifySwitches, adminRecipients, adminNumbersFor, templateStatus, templateChoice, account, gateway, gw, sendCampaign, syncDeliveryStatus,
  sendTemplate, sendAppointmentConfirmation, notifyBooking, notifyEnquiry, notifyStaff, notifyNewSubmission, notifyStaffBooking, alertAdmins,
  notifyAppointmentUpdate, sendAppointmentReminders,
  nepalMobile, toE164, prettyDate, audienceFor,
};
