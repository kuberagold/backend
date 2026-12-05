// Notification emails for website activity: enquiries, appointments and unusual activity.
// Who receives each kind is set by the superadmin (Email Notifications page). Nothing here
// ever throws: a mail problem must never break the booking or request it describes.
//
// Wording follows the company's own templates: staff emails open "Respected Sir," and close
// "Thank you, <company> Team"; customer emails open "Dear Valued Customer," and close
// "Best Regards, <company> Team".
const mongoose = require('mongoose');
const EmailSetting = require('../models/EmailSetting');
const EmailLog = require('../models/EmailLog');
const Setting = require('../models/Setting');
const Branch = require('../models/Branch');
const { sendMail, config: mailConfig, fromAddress } = require('./mailer');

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

// ---------- Formatting ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const kathmandu = (d) => new Date(d || Date.now()).toLocaleString('en-US', {
  month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kathmandu',
});

// 2026-12-06 -> "December 6, 2026" (with weekday: "Sunday, December 6, 2026")
const longDate = (ymd, weekday = false) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(ymd || '')
    : d.toLocaleDateString('en-US', { ...(weekday ? { weekday: 'long' } : {}), month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

const TYPE_LABELS = {
  exchange: 'Gold Exchange', sell_gold: 'Gold Selling', sell_silver: 'Silver Selling',
  valuation_appointment: 'Gold Valuation', general: 'General Enquiry', complaint: 'Complaint',
};
const STATUS_LABELS = {
  pending: 'Pending', contacted: 'Contacted', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled', no_show: 'Did not come',
};

// What the visit is for, in the customer's terms
const serviceOf = (i) => {
  if (i.inquiryType && i.inquiryType !== 'valuation_appointment') return TYPE_LABELS[i.inquiryType] || i.inquiryType;
  if (i.metal === 'silver') return 'Silver Exchange / Silver Selling';
  if (i.metal === 'both') return 'Gold & Silver Exchange / Selling';
  return 'Gold Exchange / Gold Selling';
};

// ---------- HTML letter ----------
// blocks: strings are paragraphs (already escaped/trusted HTML); { title, rows } is a details list
const letter = ({ siteName, heading, greeting, blocks = [], signoff, button, footer }) => {
  const para = (html) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.65">${html}</p>`;
  const details = ({ title, rows }) => {
    const shown = rows.filter(([, v]) => v !== undefined && v !== null && v !== '');
    if (!shown.length) return '';
    return `<div style="margin:6px 0 18px;padding:14px 18px;background:#fbf7ea;border-left:4px solid #E8B931;border-radius:8px">
${title ? `<div style="font-size:14px;font-weight:800;color:#0B1B3D;margin-bottom:8px">${esc(title)}</div>` : ''}
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;border-collapse:collapse;width:100%">
${shown.map(([k, v]) => `<tr><td style="padding:4px 14px 4px 0;color:#475569;white-space:nowrap;vertical-align:top">&bull;&nbsp;${esc(k)}:</td><td style="padding:4px 0;font-weight:600;color:#0f172a;white-space:pre-line">${esc(v)}</td></tr>`).join('')}
</table></div>`;
  };
  const body = blocks.filter(Boolean).map((b) => (typeof b === 'string' ? para(b) : details(b))).join('\n');
  const [closing, ...rest] = signoff;
  return `<!doctype html>
<html><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
<tr><td style="background:#0B1B3D;padding:18px 26px;color:#ffffff">
<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#E8B931;font-weight:700">${esc(siteName)}</div>
<div style="font-size:20px;font-weight:800;margin-top:4px">${esc(heading)}</div>
</td></tr>
<tr><td style="padding:24px 26px 8px">
${para(esc(greeting))}
${body}
${button ? `<p style="margin:4px 0 20px"><a href="${esc(button.href)}" style="display:inline-block;background:#E8B931;color:#0B1B3D;font-weight:800;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:13px">${esc(button.text)}</a></p>` : ''}
<p style="margin:0 0 18px;font-size:15px;line-height:1.65">${esc(closing)},<br><strong>${rest.map(esc).join('<br>')}</strong></p>
</td></tr>
<tr><td style="padding:14px 26px;background:#f8fafc;color:#64748b;font-size:12px;line-height:1.5">${footer}</td></tr>
</table></body></html>`;
};

const business = async () => {
  const s = dbReady() ? await Setting.findOne().lean().catch(() => null) : null;
  const siteName = s?.siteName || 'Kubera Gold Exchange';
  return { siteName, team: `${siteName} Team`, phone: s?.contactMobile || s?.contactPhone || '' };
};

// "Phulchowk ( Head Office )" -> "Phulchowk ( Head Office ), Lalitpur, Pulchowk"
const locationOf = async (branchName) => {
  if (!branchName) return '';
  const b = dbReady() ? await Branch.findOne({ name: branchName }).lean().catch(() => null) : null;
  return b?.address && !branchName.includes(b.address) ? `${branchName}, ${b.address}` : branchName;
};

const staffFooter = (biz) => `Sent automatically by the ${esc(biz.siteName)} website. Change who receives these emails in SuperAdmin &rarr; Email Notifications.`;
const customerFooter = (biz) => `${esc(biz.siteName)}${biz.phone ? ` &middot; ${esc(biz.phone)}` : ''} &middot; <a href="${SITE_URL}" style="color:#64748b">${esc(SITE_URL.replace(/^https?:\/\//, ''))}</a><br>You can reply to this email if you have any question.`;
const staffSignoff = (biz) => ['Thank you', biz.team];
const customerSignoff = (biz) => ['Best Regards', biz.team];

const clientRows = (i) => [
  ['Client Name', i.customerName],
  ['Phone', i.phone],
  ['Email', i.email],
  ['Service', serviceOf(i)],
  ['Purity', i.goldDetails?.carat],
  ['Weight', i.goldDetails?.weightInGrams ? `${i.goldDetails.weightInGrams} g` : ''],
  ['Estimated Value', i.goldDetails?.estimatedValue ? `Rs. ${Number(i.goldDetails.estimatedValue).toLocaleString('en-IN')}` : ''],
  ['Message', i.message],
];

const apptTime = (i) => `${longDate(i.appointmentDate, true)}, ${i.appointmentTimeSlot}`;
const apptRows = (i, location) => [
  ['Appointment Date', longDate(i.appointmentDate)],
  ['Appointment Time', i.appointmentTimeSlot],
  ['Service', serviceOf(i)],
  ['Location', location],
];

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
  const via = i.source === 'admin' ? 'Booked by our staff (phone / walk-in)' : 'Website';

  if (isBooking) {
    const location = await locationOf(i.branch);
    const staff = {
      subject: `New appointment booked: ${i.customerName}, ${longDate(i.appointmentDate)} ${i.appointmentTimeSlot}`,
      html: letter({
        siteName: biz.siteName,
        heading: 'New Appointment Booked',
        greeting: 'Respected Sir,',
        blocks: [
          i.source === 'admin' ? 'A new client appointment has been booked by our staff.' : 'A new client has booked an appointment through our website.',
          `<strong>Appointment Time:</strong> ${esc(apptTime(i))}`,
          { title: 'Client Details', rows: [...clientRows(i), ['Location', location], ['Booked Via', via], ['Booked On', kathmandu(i.createdAt)]] },
        ],
        button: { text: 'Open Appointments', href: `${SITE_URL}/admin/appointments` },
        signoff: staffSignoff(biz),
        footer: staffFooter(biz),
      }),
    };
    const customer = {
      to: i.email,
      subject: `Your appointment is booked - ${biz.siteName}`,
      html: letter({
        siteName: biz.siteName,
        heading: 'Appointment Booked',
        greeting: 'Dear Valued Customer,',
        blocks: [
          `Thank you for choosing ${esc(biz.siteName)}.`,
          'Your appointment has been successfully booked. Please find your appointment details below:',
          { title: 'Appointment Details', rows: apptRows(i, location) },
          'We look forward to welcoming you to our showroom.',
          'If you need to reschedule or cancel your appointment, please contact our team in advance.',
          `Thank you for trusting ${esc(biz.siteName)}.`,
        ],
        signoff: customerSignoff(biz),
        footer: customerFooter(biz),
      }),
    };
    return dispatch('appointment_new', { staff, customer });
  }

  const staff = {
    subject: `New enquiry received: ${i.customerName} (${TYPE_LABELS[i.inquiryType] || 'Enquiry'})`,
    html: letter({
      siteName: biz.siteName,
      heading: 'New Enquiry Received',
      greeting: 'Respected Sir,',
      blocks: [
        'A new enquiry has been received through our website. Please contact the client at the earliest.',
        { title: 'Enquiry Details', rows: [...clientRows(i), ['Branch', i.branch], ['Received On', kathmandu(i.createdAt)]] },
      ],
      button: { text: 'Open Enquiries', href: `${SITE_URL}/admin/inquiries` },
      signoff: staffSignoff(biz),
      footer: staffFooter(biz),
    }),
  };
  const customer = {
    to: i.email,
    subject: `We have received your enquiry - ${biz.siteName}`,
    html: letter({
      siteName: biz.siteName,
      heading: 'Enquiry Received',
      greeting: 'Dear Valued Customer,',
      blocks: [
        `Thank you for contacting ${esc(biz.siteName)}.`,
        'We have received your enquiry, and our team will get in touch with you shortly. Please find your enquiry details below:',
        { title: 'Enquiry Details', rows: [['Enquiry Type', TYPE_LABELS[i.inquiryType] || i.inquiryType], ['Branch', i.branch], ['Submitted On', kathmandu(i.createdAt)]] },
        biz.phone ? `If your matter is urgent, please call us at <strong>${esc(biz.phone)}</strong>.` : '',
        `Thank you for trusting ${esc(biz.siteName)}.`,
      ],
      signoff: customerSignoff(biz),
      footer: customerFooter(biz),
    }),
  };
  return dispatch('enquiry_new', { staff, customer });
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
  const location = await locationOf(a.branch);
  const status = STATUS_LABELS[a.status] || a.status;
  const previous = moved ? `${longDate(b.appointmentDate)}, ${b.appointmentTimeSlot}${b.branch !== a.branch ? ` (${b.branch})` : ''}` : '';
  const change = [statusChanged && `Status changed from ${STATUS_LABELS[b.status] || b.status} to ${status}`, moved && `Rescheduled from ${previous}`]
    .filter(Boolean).join('\n');

  const staff = {
    subject: `Appointment ${moved ? 'rescheduled' : status.toLowerCase()}: ${a.customerName}, ${longDate(a.appointmentDate)}`,
    html: letter({
      siteName: biz.siteName,
      heading: 'Appointment Updated',
      greeting: 'Respected Sir,',
      blocks: [
        'An appointment booked through our website has been updated.',
        `<strong>Appointment Time:</strong> ${esc(apptTime(a))}`,
        { title: 'Update Details', rows: [['Change', change], ['Current Status', status], ['Updated By', staffName], ['Updated On', kathmandu()]] },
        { title: 'Client Details', rows: [...clientRows(a), ['Location', location]] },
      ],
      button: { text: 'Open Appointments', href: `${SITE_URL}/admin/appointments` },
      signoff: staffSignoff(biz),
      footer: staffFooter(biz),
    }),
  };

  // The customer hears about things that matter to them, not internal steps like "contacted"
  let customer = null;
  const base = { to: a.email, signoff: customerSignoff(biz), footer: customerFooter(biz) };
  const contactLine = 'If you need to reschedule or cancel your appointment, please contact our team in advance.';
  if (a.status === 'cancelled') {
    customer = {
      ...base,
      subject: `Your appointment has been cancelled - ${biz.siteName}`,
      heading: 'Appointment Cancelled',
      blocks: [
        `We would like to inform you that your appointment with ${esc(biz.siteName)} has been cancelled.`,
        { title: 'Cancelled Appointment', rows: apptRows(a, location) },
        `If you would like to book a new appointment, please visit our website or contact our team${biz.phone ? ` at <strong>${esc(biz.phone)}</strong>` : ''}.`,
        'We hope to welcome you soon.',
      ],
      button: { text: 'Book a New Appointment', href: `${SITE_URL}/book-valuation` },
    };
  } else if (moved) {
    customer = {
      ...base,
      subject: `Your appointment has been rescheduled - ${biz.siteName}`,
      heading: 'Appointment Rescheduled',
      blocks: [
        `Thank you for choosing ${esc(biz.siteName)}.`,
        'Your appointment has been rescheduled. Please find your updated appointment details below:',
        { title: 'Updated Appointment Details', rows: [...apptRows(a, location), ['Previous Time', previous]] },
        'We look forward to welcoming you to our showroom.',
        contactLine,
        `Thank you for trusting ${esc(biz.siteName)}.`,
      ],
    };
  } else if (a.status === 'confirmed') {
    customer = {
      ...base,
      subject: `Your appointment is confirmed - ${biz.siteName}`,
      heading: 'Appointment Confirmed',
      blocks: [
        `Thank you for choosing ${esc(biz.siteName)}.`,
        'We are pleased to confirm your appointment. Please find your appointment details below:',
        { title: 'Appointment Details', rows: apptRows(a, location) },
        'Please bring your gold or silver items and a valid photo ID. We look forward to welcoming you to our showroom.',
        contactLine,
        `Thank you for trusting ${esc(biz.siteName)}.`,
      ],
    };
  }
  await dispatch('appointment_changed', {
    staff,
    customer: customer && {
      to: customer.to,
      subject: customer.subject,
      html: letter({ siteName: biz.siteName, greeting: 'Dear Valued Customer,', ...customer }),
    },
  });
};

// ---------- Unusual activity (staff only) ----------
const SECURITY_TITLES = {
  failed_login: 'Wrong password entered', login_blocked: 'Login blocked (possible password guessing)', inactive_login: 'Deactivated account tried to log in',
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
      html: letter({
        siteName: biz.siteName,
        heading: 'Unusual Activity Detected',
        greeting: 'Respected Sir,',
        blocks: [
          `Unusual activity has been detected on our website${severity === 'high' ? ' and needs your attention' : ''}. Please review it at the earliest.`,
          `<strong>${esc(escalated ? `${title} (repeated)` : title)}</strong>${event.detail ? `<br>${esc(event.detail)}` : ''}`,
          {
            title: 'Activity Details',
            rows: [
              ['Severity', severity[0].toUpperCase() + severity.slice(1)],
              ['Account', event.email],
              ['Times This Hour', event.count > 1 ? String(event.count) : ''],
              ['Network Address', event.ip],
              ['Location', where],
              ['Device', [event.browser, event.os, event.device].filter(Boolean).join(' · ')],
              ['Page', event.path],
              ['Time', kathmandu(event.lastAt)],
            ],
          },
          'If this activity was not expected, please change the affected password and deactivate the account if needed.',
        ],
        button: { text: 'Review in Visitors & Security', href: `${SITE_URL}/admin/visitors` },
        signoff: staffSignoff(biz),
        footer: staffFooter(biz),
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
    html: letter({
      siteName: biz.siteName,
      heading: `Test Email: ${ev?.label || key}`,
      greeting: 'Respected Sir,',
      blocks: [
        'This is a test email from the Email Notifications page. Real emails of this kind will be sent to the same To, CC and BCC addresses.',
        { title: 'Recipients', rows: [['To', rule.to.join(', ')], ['CC', rule.cc.join(', ')], ['BCC', rule.bcc.length ? `${rule.bcc.length} hidden address(es)` : ''], ['Sent On', kathmandu()]] },
      ],
      signoff: staffSignoff(biz),
      footer: staffFooter(biz),
    }),
  });
};

module.exports = {
  EVENTS, EVENT_KEYS, SEVERITIES, getRules, validEmail,
  notifyNewInquiry, notifyAppointmentChanged, notifySecurity, sendTest,
};
