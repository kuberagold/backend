// A follow-up note for staff about a WhatsApp conversation ("call back about pricing on Monday")
const mongoose = require('mongoose');

const whatsappReminderSchema = new mongoose.Schema(
  {
    audience: { type: mongoose.Schema.Types.ObjectId, ref: 'WhatsappAudience', required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, default: '', trim: true, maxlength: 1000 },
    reminderDate: { type: Date, required: true },
    done: { type: Boolean, default: false },
    doneAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

whatsappReminderSchema.index({ done: 1, reminderDate: 1 });
whatsappReminderSchema.index({ audience: 1, reminderDate: 1 });

module.exports = mongoose.model('WhatsappReminder', whatsappReminderSchema);
