// Block list for the public form: normalizing values and checking a submission against it.
const mongoose = require('mongoose');
const BlockedEntry = require('../models/BlockedEntry');

const KINDS = ['ip', 'phone', 'email', 'device'];

// Same value however it was typed: phone = last 10 digits (drops +977 / spaces), email lower-case
const normalize = (kind, raw) => {
  const v = String(raw || '').trim().slice(0, 254);
  if (kind === 'phone') return v.replace(/\D/g, '').slice(-10);
  if (kind === 'email') return v.toLowerCase();
  if (kind === 'ip') return v.replace(/^::ffff:/, '').toLowerCase();
  if (kind === 'device') return /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : '';
  return '';
};

// Returns the matching entry (and counts the refused attempt), or null
const findBlock = async ({ ip, phone, email, device }) => {
  if (mongoose.connection.readyState !== 1) return null;
  const or = [['ip', ip], ['phone', phone], ['email', email], ['device', device]]
    .map(([kind, raw]) => ({ kind, value: normalize(kind, raw) }))
    .filter((c) => c.value && !(c.kind === 'phone' && c.value.length < 7));
  if (!or.length) return null;
  const now = new Date();
  const hit = await BlockedEntry.findOne({
    $or: or,
    // TTL deletion can lag up to a minute, so check the time too
    expiresAt: mongoose.trusted({ $not: { $lte: now } }),
  }).lean();
  if (hit) await BlockedEntry.updateOne({ _id: hit._id }, { $inc: { attempts: 1 }, $set: { lastAttemptAt: now } });
  return hit;
};

module.exports = { KINDS, normalize, findBlock };
