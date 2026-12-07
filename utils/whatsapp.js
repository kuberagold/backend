// Automatic WhatsApp messages through the AakashTel (Aakash Dial) gateway.
// Docs: https://developers.aakashdial.com/docs/whatsapp/intro
//
// Each message is a Meta-approved template sent as a one-recipient campaign
// (POST /whatsapp/api/v2/campaigns). A template is used only when its ID is set in .env, so
// each one can be switched on when Meta approves it:
//
//   key                      env variable                  variables, in this order ({{1}}, {{2}} ...)
//   appointment_confirmed    AAKASH_WA_TEMPLATE_ID         name, branch, date, time slot, branch phone
//   appointment_rescheduled  AAKASH_WA_TPL_RESCHEDULED     name, branch, new date, new time
//   appointment_cancelled    AAKASH_WA_TPL_CANCELLED       name, date, time, phone
//   appointment_reminder     AAKASH_WA_TPL_REMINDER        name, branch, time, map link
//   visit_thank_you          AAKASH_WA_TPL_THANK_YOU       name, review or feedback link
//   enquiry_received         AAKASH_WA_TPL_ENQUIRY         name
//   staff_new_booking        AAKASH_WA_TPL_STAFF_BOOKING   customer name, phone, branch, date, time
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

const TEMPLATES = {
  appointment_confirmed: { env: 'AAKASH_WA_TEMPLATE_ID', label: 'Appointment confirmed', to: 'customer' },
  appointment_rescheduled: { env: 'AAKASH_WA_TPL_RESCHEDULED', label: 'Appointment rescheduled', to: 'customer' },
  appointment_cancelled: { env: 'AAKASH_WA_TPL_CANCELLED', label: 'Appointment cancelled', to: 'customer' },
  appointment_reminder: { env: 'AAKASH_WA_TPL_REMINDER', label: 'Appointment reminder (morning of the visit)', to: 'customer' },
  visit_thank_you: { env: 'AAKASH_WA_TPL_THANK_YOU', label: 'Thank you after a completed visit', to: 'customer' },
  enquiry_received: { env: 'AAKASH_WA_TPL_ENQUIRY', label: 'Enquiry received', to: 'customer' },
  staff_new_booking: { env: 'AAKASH_WA_TPL_STAFF_BOOKING', label: 'Staff alert: new booking or enquiry', to: 'staff' },
};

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
const templateId = (name) => {
  const id = Number(process.env[TEMPLATES[name]?.env]);
  return id > 0 ? id : null;
};
// Kept for the existing callers: the confirmation template's settings, or null
const config = () => {
  const acc = account();
  const id = templateId('appointment_confirmed');
  return acc && id ? { ...acc, templateId: id } : null;
};
// Which templates are ready to send (for the admin page)
const templateStatus = () => {
  const on = Boolean(account());
  return Object.entries(TEMPLATES).map(([key, t]) => ({ key, label: t.label, to: t.to, env: t.env, ready: on && Boolean(templateId(key)) }));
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
  ? (await Setting.findOne().select('+whatsappStaffNumbers').lean()) || {}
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
  const id = templateId(name);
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

  const res = await fetchImpl(`${gateway()}/whatsapp/api/v2/campaigns?app_id=${encodeURIComponent(acc.appId)}`, {
    method: 'POST',
    // The gateway wants the key as it is: with "Bearer " in front it answers 401 (checked 2026-12-07)
    headers: { Authorization: acc.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `${name} ${String(inquiryId || '').slice(-8)} ${new Date().toISOString().slice(0, 16)}`.replace(/\s+/g, ' ').trim(),
      recipients: [{ country_code: '977', phone_number: np }],
      template_id: id,
      message: [{ type: 'body', parameters: values.map((v) => ({ type: 'text', text: String(v || '-').slice(0, 200) })) }],
      // No start_date_time: the gateway refuses null ("must be a string") and sends at once without it
      timezone: 'Asia/Kathmandu',
    }),
    signal: AbortSignal.timeout(8000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    const reason = `${res.status} ${body.message || ''}`.trim();
    await log('failed', { error: reason.slice(0, 300) });
    return { status: 'failed', reason };
  }
  // The campaign ID, when the gateway returns one, links this entry to its delivery logs
  const ref = body.data?.campaign_id || body.data?.id || body.data?._id || body.campaign_id || body.id;
  await log('queued', ref ? { campaignId: String(ref).slice(0, 100) } : {});
  return { status: 'sent' };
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

const notifyBooking = (booking) => safely('Confirmation', () => sendAppointmentConfirmation(plain(booking)));

// After the contact form (not a booking)
const notifyEnquiry = (inquiry) => safely('Enquiry receipt', () => {
  const i = plain(inquiry);
  return sendTemplate('enquiry_received', i.phone, [i.customerName], { recipientName: i.customerName, inquiryId: i._id });
});

// Staff changed an appointment: rescheduled, cancelled or completed
const notifyAppointmentUpdate = (before, after) => safely('Appointment update', async () => {
  const b = plain(before);
  const a = plain(after);
  if (!a.appointmentDate) return { status: 'skipped' };
  const moved = b.appointmentDate !== a.appointmentDate || b.appointmentTimeSlot !== a.appointmentTimeSlot || b.branch !== a.branch;
  const opts = { recipientName: a.customerName, inquiryId: a._id };
  if (a.status === 'cancelled' && b.status !== 'cancelled') {
    return sendTemplate('appointment_cancelled', a.phone, [a.customerName, prettyDate(a.appointmentDate), a.appointmentTimeSlot, await contactNumber()], opts);
  }
  if (a.status === 'completed' && b.status !== 'completed') {
    const s = await settings();
    return sendTemplate('visit_thank_you', a.phone, [a.customerName, s.business?.googleReviewUrl || `${SITE_URL}/contact`], opts);
  }
  if (moved && a.status !== 'cancelled') {
    return sendTemplate('appointment_rescheduled', a.phone, [a.customerName, a.branch, prettyDate(a.appointmentDate), a.appointmentTimeSlot], opts);
  }
  return { status: 'skipped' };
});

// The morning of the visit (daily timer, see sendAppointmentReminders)
const sendReminder = async (appt) => {
  const branch = await branchInfo(appt.branch);
  const map = branch.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`Kubera Gold Exchange ${branch.address || appt.branch}`)}`;
  return sendTemplate('appointment_reminder', appt.phone, [appt.customerName, appt.branch, appt.appointmentTimeSlot, map],
    { recipientName: appt.customerName, inquiryId: appt._id });
};

// ---- Staff alerts ----

// One message to each staff number set in the admin WhatsApp page
const notifyStaff = (inquiry) => safely('Staff alert', async () => {
  const i = plain(inquiry);
  if (!account() || !templateId('staff_new_booking')) return { status: 'off' };
  const numbers = ((await settings()).whatsappStaffNumbers || []).slice(0, 10);
  const values = [i.customerName, i.phone, i.branch || '-', i.appointmentDate ? prettyDate(i.appointmentDate) : 'Enquiry', i.appointmentTimeSlot || '-'];
  const results = await Promise.all(numbers.map((n) => sendTemplate('staff_new_booking', n, values, { inquiryId: i._id }).catch((e) => ({ status: 'failed', reason: e.message }))));
  return { status: results.some((r) => r.status === 'sent') ? 'sent' : 'skipped' };
});

// New website booking or enquiry: the customer's message and the staff alert together
const notifyNewSubmission = (inquiry) => Promise.all([
  plain(inquiry).appointmentDate ? notifyBooking(inquiry) : notifyEnquiry(inquiry),
  notifyStaff(inquiry),
]);

// ---- Daily reminders ----
// Today's open appointments (Nepal date) that have not had their reminder. Called by the
// morning timer; at most 40 a run, 5 at a time, so it fits the serverless time limit.
const sendAppointmentReminders = async () => {
  if (!dbReady() || !account() || !templateId('appointment_reminder')) return { status: 'off', sent: 0 };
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

module.exports = {
  TEMPLATES, templateStatus, account, config, gateway,
  sendTemplate, sendAppointmentConfirmation, notifyBooking, notifyEnquiry, notifyStaff, notifyNewSubmission,
  notifyAppointmentUpdate, sendAppointmentReminders,
  nepalMobile, toE164, prettyDate, audienceFor,
};
