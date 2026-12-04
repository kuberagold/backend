// Appointment confirmations on WhatsApp through the AakashTel (Aakash Dial) gateway.
// Docs: https://developers.aakashdial.com/docs/whatsapp/intro
// Off unless AAKASH_WA_API_KEY, AAKASH_WA_APP_ID and AAKASH_WA_TEMPLATE_ID are all set.
const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const memoryStore = require('./memoryStore');

const GATEWAY = 'https://gateway.aakashpay.com';

const config = () => {
  const { AAKASH_WA_API_KEY: key, AAKASH_WA_APP_ID: appId, AAKASH_WA_TEMPLATE_ID: templateId } = process.env;
  return key && appId && Number(templateId) > 0 ? { key, appId, templateId: Number(templateId) } : null;
};

// Nepali mobile numbers only (98xxxxxxxx / 97xxxxxxxx), with or without 977 in front
const nepalMobile = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^(00)?977/, '');
  return /^9[678]\d{8}$/.test(digits) ? digits : null;
};

// 2026-12-06 -> "Sunday, 6 December 2026"
const prettyDate = (ymd) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? ymd
    : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const contactNumber = async () => {
  const s = mongoose.connection.readyState === 1 ? await Setting.findOne().lean() : memoryStore.settings;
  return s?.contactMobile || s?.contactPhone || '';
};

// Template "appointment_confirmed": {{1}} name, {{2}} branch, {{3}} date, {{4}} time, {{5}} phone
const sendAppointmentConfirmation = async (booking, { fetchImpl = fetch } = {}) => {
  const cfg = config();
  if (!cfg) return { status: 'off' };
  const phone = nepalMobile(booking.phone);
  if (!phone) return { status: 'skipped', reason: 'Not a Nepali mobile number' };

  const values = [booking.customerName, booking.branch, prettyDate(booking.appointmentDate), booking.appointmentTimeSlot, await contactNumber()];
  const res = await fetchImpl(`${GATEWAY}/whatsapp/api/v2/campaigns?app_id=${encodeURIComponent(cfg.appId)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `Appointment ${String(booking._id || booking.id || '').slice(-8)} ${booking.appointmentDate}`.trim(),
      recipients: [{ country_code: '977', phone_number: phone }],
      template_id: cfg.templateId,
      message: [{ type: 'body', parameters: values.map((v) => ({ type: 'text', text: String(v || '-').slice(0, 200) })) }],
      start_date_time: null,
      timezone: 'Asia/Kathmandu',
    }),
    signal: AbortSignal.timeout(8000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) return { status: 'failed', reason: `${res.status} ${body.message || ''}`.trim() };
  return { status: 'sent' };
};

// Never lets a WhatsApp problem affect the booking itself
const notifyBooking = async (booking) => {
  try {
    const result = await sendAppointmentConfirmation(booking);
    if (result.status === 'failed') console.error('[WhatsApp] Confirmation not sent:', result.reason);
    return result;
  } catch (err) {
    console.error('[WhatsApp] Confirmation not sent:', err.message);
    return { status: 'failed', reason: err.message };
  }
};

module.exports = { sendAppointmentConfirmation, notifyBooking, nepalMobile, prettyDate, config };
