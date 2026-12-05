// Notification emails for website activity: enquiries, appointments and unusual activity.
// Who receives each kind is set by the superadmin (Email Notifications page). Nothing here
// ever throws: a mail problem must never break the booking or request it describes.
const mongoose = require('mongoose');
const EmailSetting = require('../models/EmailSetting');
const EmailLog = require('../models/EmailLog');
const Setting = require('../models/Setting');
const { sendMail, config: mailConfig, fromAddress } = require('./mailer');
const { prettyDate } = require('./whatsapp');

const SITE_URL = (process.env.PUBLIC_SITE_URL || 'https://www.kuberagoldexchange.com').replace(/\/+$/, '');
const dbReady = () => mongoose.connection.readyState === 1;
const SEVERITIES = ['info', 'low', 'medium', 'high'];
// At most this many unusual-activity emails an hour, so an attack can't flood the inbox
const SECURITY_EMAILS_PER_HOUR = 20;

// The kinds of activity that can send email, in the order the admin page shows them
const EVENTS = [
  { key: 'enquiry_new', label: 'New enquiry', help: 'Someone sends an enquiry from the website (not a booking).', customer: true },
  { key: 'appointment_new', label: 'New appointment', help: 'A valuation appointment is booked, on the website or by staff.', customer: true },
  { key: 'appointment_changed', label: 'Appointment updated', help: 'Staff confirm, cancel, complete or reschedule an appointment.', customer: true },
  { key: 'security_alert', label: 'Unusual activity', help: 'Failed or blocked logins, request floods, staff sign-ins from a new place or device, and similar.', security: true },
];
const EVENT_KEYS = EVENTS.map((e) => e.key);

const defaultRule = (key) => ({
  key,
  enabled: true,
  to: fromAddress() ? [fromAddress()] : [],
  cc: [],
  bcc: [],
  customerCopy: false,
  minSeverity: 'medium',
});

// Every rule, filled in with defaults for any kind not saved yet
const getRules = async () => {
  const doc = dbReady() ? await EmailSetting.findOne().lean() : null;
  const saved = new Map((doc?.rules || []).map((r) => [r.key, r]));
  return EVENT_KEYS.map((key) => ({ ...defaultRule(key), ...(saved.get(key) || {}) }));
};

// ---------- HTML ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const kathmandu = (d) => new Date(d || Date.now()).toLocaleString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kathmandu',
});

const layout = ({ heading, intro, rows = [], button, footer, siteName }) => `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
<tr><td style="background:#0B1B3D;padding:18px 24px;color:#ffffff">
<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#E8B931;font-weight:700">${esc(siteName)}</div>
<div style="font-size:20px;font-weight:800;margin-top:4px">${esc(heading)}</div>
</td></tr>
<tr><td style="padding:20px 24px">
${intro ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.6">${intro}</p>` : ''}
${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-collapse:collapse">
${rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `<tr>
<td style="padding:8px 12px 8px 0;color:#64748b;white-space:nowrap;vertical-align:top;border-bottom:1px solid #f1f5f9">${esc(k)}</td>
<td style="padding:8px 0;font-weight:600;border-bottom:1px solid #f1f5f9;white-space:pre-line">${esc(v)}</td></tr>`).join('')}
</table>` : ''}
${button ? `<p style="margin:20px 0 0"><a href="${esc(button.href)}" style="display:inline-block;background:#E8B931;color:#0B1B3D;font-weight:800;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:13px">${esc(button.text)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:14px 24px;background:#f8fafc;color:#64748b;font-size:12px;line-height:1.5">${footer || `Sent automatically by the ${esc(siteName)} website.`}</td></tr>
</table></body></html>`;

const TYPE_LABELS = {
  exchange: 'Gold exchange', sell_gold: 'Sell gold', sell_silver: 'Sell silver',
  valuation_appointment: 'Valuation appointment', general: 'General question', complaint: 'Complaint',
};
const STATUS_LABELS = {
  pending: 'Pending', contacted: 'Contacted', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled', no_show: 'Did not come',
};

const business = async () => {
  const s = dbReady() ? await Setting.findOne().lean().catch(() => null) : null;
  return { siteName: s?.siteName || 'Kubera Gold Exchange', phone: s?.contactMobile || s?.contactPhone || '' };
};

const metalRows = (i) => [
  ['Metal', i.metal ? i.metal[0].toUpperCase() + i.metal.slice(1) : ''],
  ['Purity', i.goldDetails?.carat],
  ['Weight', i.goldDetails?.weightInGrams ? `${i.goldDetails.weightInGrams} g` : ''],
  ['Estimated value', i.goldDetails?.estimatedValue ? `Rs. ${Number(i.goldDetails.estimatedValue).toLocaleString('en-IN')}` : ''],
];
const customerRows = (i) => [['Name', i.customerName], ['Phone', i.phone], ['Email', i.email]];
const visitRows = (i) => [['Branch', i.branch], ['Date', i.appointmentDate ? prettyDate(i.appointmentDate) : ''], ['Time', i.appointmentTimeSlot]];

// ---------- Sending + log ----------
const log = (entry) => (dbReady() ? EmailLog.create(entry).catch((err) => console.warn(`[Email log] ${err.message}`)) : null);

const deliver = async ({ event, audience, to, cc = [], bcc = [], subject, html }) => {
  if (!mailConfig()) return { status: 'off' };
  try {
    await sendMail({ to, cc, bcc, subject, html });
    await log({ event, audience, subject, to, cc, bcc, status: 'sent' });
    return { status: 'sent' };
  } catch (err) {
    console.error(`[Email] ${event} not sent: ${err.message}`);
    await log({ event, audience, subject, to, cc, bcc, status: 'failed', error: String(err.message).slice(0, 500) });
    return { status: 'failed', reason: err.message };
  }
};

const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));

// One event -> staff email (per the rule) and, if switched on, a copy for the customer
const dispatch = async (key, { staff, customer }) => {
  try {
    if (!mailConfig()) return;
    const rule = (await getRules()).find((r) => r.key === key);
    if (!rule?.enabled) return;
    const jobs = [];
    if (staff && rule.to.length) jobs.push(deliver({ event: key, audience: 'staff', to: rule.to, cc: rule.cc, bcc: rule.bcc, ...staff }));
    if (customer && rule.customerCopy && validEmail(customer.to)) {
      jobs.push(deliver({ event: key, audience: 'customer', to: [customer.to], subject: customer.subject, html: customer.html }));
    }
    await Promise.all(jobs);
  } catch (err) {
    console.error(`[Email] ${key}: ${err.message}`);
  }
};

// ---------- Enquiries and appointments ----------
// A new enquiry or booking (website form or staff booking)
const notifyNewInquiry = async (inquiry) => {
  const i = inquiry?.toObject ? inquiry.toObject() : inquiry;
  if (!i) return;
  const biz = await business();
  const isBooking = Boolean(i.appointmentDate);
  const key = isBooking ? 'appointment_new' : 'enquiry_new';
  const by = i.source === 'admin' ? 'Booked by staff' : 'Website';
  const rows = [
    ...customerRows(i),
    ['Type', TYPE_LABELS[i.inquiryType] || i.inquiryType],
    ...(isBooking ? visitRows(i) : [['Branch', i.branch]]),
    ...metalRows(i),
    ['Message', i.message],
    ['Source', by],
    ['Received', kathmandu(i.createdAt)],
  ];
  const staff = {
    subject: isBooking
      ? `New appointment: ${i.customerName}, ${prettyDate(i.appointmentDate)} ${i.appointmentTimeSlot}`
      : `New enquiry: ${i.customerName} (${TYPE_LABELS[i.inquiryType] || 'Enquiry'})`,
    html: layout({
      siteName: biz.siteName,
      heading: isBooking ? 'New appointment booked' : 'New enquiry received',
      rows,
      button: { text: isBooking ? 'Open appointments' : 'Open enquiries', href: `${SITE_URL}/admin/${isBooking ? 'appointments' : 'inquiries'}` },
    }),
  };
  const customer = {
    to: i.email,
    subject: isBooking ? `Your appointment at ${biz.siteName}` : `We received your enquiry - ${biz.siteName}`,
    html: layout({
      siteName: biz.siteName,
      heading: isBooking ? 'Your appointment is booked' : 'Thank you for your enquiry',
      intro: `Dear ${esc(i.customerName)},<br>${isBooking
        ? 'Your valuation appointment is registered. Please bring your gold or silver and a valid ID.'
        : 'We have received your enquiry. Our team will contact you soon.'}`,
      rows: isBooking ? visitRows(i) : [['Type', TYPE_LABELS[i.inquiryType] || i.inquiryType], ['Branch', i.branch]],
      footer: `${esc(biz.siteName)}${biz.phone ? ` &middot; ${esc(biz.phone)}` : ''} &middot; <a href="${SITE_URL}" style="color:#64748b">${esc(SITE_URL.replace(/^https?:\/\//, ''))}</a><br>You can reply to this email if you have a question.`,
    }),
  };
  await dispatch(key, { staff, customer });
};

// Staff changed an appointment's status or moved it
const notifyAppointmentChanged = async (before, after, staffName = '') => {
  const b = before || {};
  const a = after?.toObject ? after.toObject() : after;
  if (!a?.appointmentDate) return;
  const moved = b.appointmentDate !== a.appointmentDate || b.appointmentTimeSlot !== a.appointmentTimeSlot || b.branch !== a.branch;
  const statusChanged = b.status !== a.status;
  if (!moved && !statusChanged) return; // notes only: no email
  const biz = await business();
  const what = [
    statusChanged && `Status: ${STATUS_LABELS[b.status] || b.status} → ${STATUS_LABELS[a.status] || a.status}`,
    moved && `Moved from ${prettyDate(b.appointmentDate)} ${b.appointmentTimeSlot} (${b.branch})`,
  ].filter(Boolean).join('\n');
  const staff = {
    subject: `Appointment ${moved ? 'rescheduled' : (STATUS_LABELS[a.status] || a.status).toLowerCase()}: ${a.customerName}, ${prettyDate(a.appointmentDate)}`,
    html: layout({
      siteName: biz.siteName,
      heading: 'Appointment updated',
      rows: [['Change', what], ...customerRows(a), ...visitRows(a), ['Status', STATUS_LABELS[a.status] || a.status], ['Changed by', staffName], ['When', kathmandu()]],
      button: { text: 'Open appointments', href: `${SITE_URL}/admin/appointments` },
    }),
  };
  // The customer hears about things that matter to them, not internal steps
  const tell = moved || ['confirmed', 'cancelled'].includes(a.status);
  const customer = tell ? {
    to: a.email,
    subject: a.status === 'cancelled' ? `Your appointment is cancelled - ${biz.siteName}`
      : moved ? `Your appointment has a new time - ${biz.siteName}` : `Your appointment is confirmed - ${biz.siteName}`,
    html: layout({
      siteName: biz.siteName,
      heading: a.status === 'cancelled' ? 'Appointment cancelled' : moved ? 'Appointment rescheduled' : 'Appointment confirmed',
      intro: `Dear ${esc(a.customerName)},<br>${a.status === 'cancelled'
        ? 'Your valuation appointment below has been cancelled. You are welcome to book a new time on our website.'
        : moved ? 'Your valuation appointment has a new date or time. Please see the details below.'
          : 'Your valuation appointment is confirmed. We look forward to seeing you.'}`,
      rows: visitRows(a),
      button: a.status === 'cancelled' ? { text: 'Book a new time', href: `${SITE_URL}/book-valuation` } : undefined,
      footer: `${esc(biz.siteName)}${biz.phone ? ` &middot; ${esc(biz.phone)}` : ''}<br>You can reply to this email if you have a question.`,
    }),
  } : null;
  await dispatch('appointment_changed', { staff, customer });
};

// ---------- Unusual activity ----------
const SECURITY_TITLES = {
  failed_login: 'Wrong password entered', login_blocked: 'Login blocked (password guessing?)', inactive_login: 'Deactivated account tried to log in',
  register_blocked: 'Staff sign-up attempts blocked', rate_limited: 'Too many requests from one address', form_flood: 'Too many forms from one address',
  new_login_location: 'Staff sign-in from a new place or device', staff_login: 'Staff signed in', password_changed: 'Password changed',
  password_reset: 'Password reset by an admin', many_sessions: 'Many visits from one address', hidden_page: 'Hidden page opened',
  rapid_browsing: 'Very fast browsing (possible bot)',
};

// Called by the security log for a new record (first time this hour) or when one turns high
const notifySecurity = async (event, { escalated = false } = {}) => {
  try {
    if (!event || !mailConfig() || !dbReady()) return;
    const rule = (await getRules()).find((r) => r.key === 'security_alert');
    if (!rule?.enabled || !rule.to.length) return;
    const severity = escalated ? 'high' : event.severity;
    if (SEVERITIES.indexOf(severity) < SEVERITIES.indexOf(rule.minSeverity)) return;
    const recent = await EmailLog.countDocuments({ event: 'security_alert', createdAt: { $gte: new Date(Date.now() - 3600e3) } });
    if (recent >= SECURITY_EMAILS_PER_HOUR) return;
    const biz = await business();
    const title = SECURITY_TITLES[event.type] || event.type;
    const where = [event.city, event.countryName].filter(Boolean).join(', ');
    await deliver({
      event: 'security_alert', audience: 'staff', to: rule.to, cc: rule.cc, bcc: rule.bcc,
      subject: `${severity === 'high' ? '[HIGH] ' : ''}Unusual activity: ${title}`,
      html: layout({
        siteName: biz.siteName,
        heading: escalated ? `${title} (repeated)` : title,
        intro: esc(event.detail),
        rows: [
          ['Severity', severity[0].toUpperCase() + severity.slice(1)],
          ['Account', event.email],
          ['Times this hour', event.count > 1 ? String(event.count) : ''],
          ['Network address', event.ip],
          ['Location', where],
          ['Device', [event.browser, event.os, event.device].filter(Boolean).join(' · ')],
          ['Page', event.path],
          ['When', kathmandu(event.lastAt)],
        ],
        button: { text: 'Review in Visitors & Security', href: `${SITE_URL}/admin/visitors` },
      }),
    });
  } catch (err) {
    console.error(`[Email] security_alert: ${err.message}`);
  }
};

// ---------- Test ----------
const sendTest = async (key, rule) => {
  const ev = EVENTS.find((e) => e.key === key);
  const biz = await business();
  return deliver({
    event: key, audience: 'test', to: rule.to, cc: rule.cc, bcc: rule.bcc,
    subject: `Test: ${ev?.label || key} - ${biz.siteName}`,
    html: layout({
      siteName: biz.siteName,
      heading: `Test email: ${ev?.label || key}`,
      intro: 'This is a test from the Email Notifications page. Real emails of this kind will go to the same To, CC and BCC addresses.',
      rows: [['To', rule.to.join(', ')], ['CC', rule.cc.join(', ')], ['BCC', rule.bcc.length ? `${rule.bcc.length} hidden address(es)` : ''], ['Sent', kathmandu()]],
    }),
  });
};

module.exports = {
  EVENTS, EVENT_KEYS, SEVERITIES, getRules, validEmail,
  notifyNewInquiry, notifyAppointmentChanged, notifySecurity, sendTest,
};
