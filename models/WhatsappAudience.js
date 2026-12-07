// One WhatsApp conversation per phone number ("audience" in the WhatsApp module docs).
// Created when a customer writes to us (webhook) or when we send them a template message.
const mongoose = require('mongoose');

const whatsappAudienceSchema = new mongoose.Schema(
  {
    phoneNumber: { type: String, required: true, unique: true, trim: true }, // +977XXXXXXXXXX
    appId: { type: String, default: '' }, // provider app the customer wrote to
    name: { type: String, default: '', trim: true, maxlength: 120 },
    status: { type: String, enum: ['active', 'archived'], default: 'active' },
    lastMessageAt: { type: Date, default: null },
    lastMessage: { type: String, default: '', maxlength: 300 }, // preview in the list
    lastInboundAt: { type: Date, default: null }, // starts WhatsApp's 24-hour reply window
    unreadCount: { type: Number, default: 0, min: 0 },
    // Customer replied STOP: no more customer messages to this number
    optedOut: { type: Boolean, default: false },
    optedOutAt: { type: Date, default: null },
    // AI assistant assigned at the provider (kept for when the provider offers it)
    aiAgentStatus: { type: Boolean, default: false },
    aiAgentId: { type: String, default: '' },
  },
  { timestamps: true }
);

whatsappAudienceSchema.index({ lastMessageAt: -1 });
whatsappAudienceSchema.index({ unreadCount: 1, lastMessageAt: -1 });

module.exports = mongoose.model('WhatsappAudience', whatsappAudienceSchema);
