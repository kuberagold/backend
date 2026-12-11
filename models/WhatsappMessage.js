// Every WhatsApp message in or out: our own log of message IDs and delivery status.
const mongoose = require('mongoose');

const STATUSES = ['received', 'queued', 'sent', 'delivered', 'read', 'failed', 'skipped'];

const whatsappMessageSchema = new mongoose.Schema(
  {
    audience: { type: mongoose.Schema.Types.ObjectId, ref: 'WhatsappAudience', required: true },
    direction: { type: String, enum: ['in', 'out'], required: true },
    // Provider's message ID (wamid...): unique, so a webhook delivered twice is stored once
    messageId: { type: String, default: undefined, trim: true },
    // For messages we send: the campaign ID the gateway returned (matches its delivery logs)
    campaignId: { type: String, default: '' },
    // The campaign name we gave the gateway: its delivery logs repeat it, so a message whose send
    // reply had no campaign ID is still matched to its delivery status (utils/whatsapp.js)
    campaignName: { type: String, default: '' },
    messageType: { type: String, default: 'text' }, // text | template
    appId: { type: String, default: '' },
    // The provider's webhook body as received (payload_json in the docs), at most 8 KB
    payloadJson: { type: String, default: '', select: true },
    template: { type: String, default: '' }, // our template key, e.g. appointment_confirmed
    message: { type: String, default: '', maxlength: 4096 },
    source: { type: String, default: '' }, // sender number
    destination: { type: String, default: '' }, // receiver number
    status: { type: String, enum: STATUSES, default: 'received' },
    error: { type: String, default: '' },
    readByStaff: { type: Boolean, default: false },
    providerTimestamp: { type: Date, default: null },
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    inquiry: { type: mongoose.Schema.Types.ObjectId, ref: 'Inquiry', default: null },
  },
  { timestamps: true }
);

// Duplicate webhook deliveries carry the same message ID
whatsappMessageSchema.index({ messageId: 1 }, { unique: true, partialFilterExpression: { messageId: { $type: 'string' } } });
whatsappMessageSchema.index({ audience: 1, createdAt: -1 });
whatsappMessageSchema.index({ direction: 1, readByStaff: 1 });
// Delivery status from the gateway logs is matched by campaign ID
whatsappMessageSchema.index({ campaignId: 1 }, { partialFilterExpression: { campaignId: { $gt: '' } } });

module.exports = mongoose.model('WhatsappMessage', whatsappMessageSchema);
module.exports.STATUSES = STATUSES;
