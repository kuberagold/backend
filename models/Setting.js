const mongoose = require('mongoose');

// One document holds the site-wide settings managed from SuperAdmin > System Settings.
// Defaults are only the first-run values; everything here is editable in the admin panel.
const settingSchema = new mongoose.Schema(
  {
    siteName: { type: String, default: 'Kubera Gold Exchange' },
    officialSlogan: { type: String, default: 'EXACT PURITY. MAXIMUM VALUE.' },
    tagLine: { type: String, default: 'German XRF Technology | Transparent Valuation | Fast Process | Secure Payments' },
    aboutShort: {
      type: String,
      default: "Nepal's destination for old gold and silver exchange, with computerised German XRF purity testing and payment by bank transfer or account-payee cheque."
    },
    contactEmail: { type: String, default: 'info@kuberagoldnepal.com' },
    contactPhone: { type: String, default: '+977 1 4256789' },
    contactMobile: { type: String, default: '+977 98510 12345' },
    whatsapp: { type: String, default: '+9779851012345' },
    address: { type: String, default: 'Dharmapath, New Road (Opposite Bishal Bazaar), Kathmandu, Nepal' },
    businessHours: { type: String, default: 'Sunday – Friday: 10:00 AM – 6:30 PM (Saturday Closed)' },
    logoUrl: { type: String, default: '/logo-transparent.png' },
    socialLinks: {
      facebook: { type: String, default: '' },
      instagram: { type: String, default: '' },
      tiktok: { type: String, default: '' },
      youtube: { type: String, default: '' },
      x: { type: String, default: '' },
      linkedin: { type: String, default: '' }
    },
    // Company facts shown on the About page and footer, and given to Google in the structured data.
    // Blank fields are simply not shown.
    business: {
      legalName: { type: String, default: '' },
      panNumber: { type: String, default: '' },
      registrationNumber: { type: String, default: '' },
      establishedYear: { type: Number, default: null },
      // Google Business Profile (Maps) link, and the link that opens "Write a review"
      googleBusinessUrl: { type: String, default: '' },
      googleReviewUrl: { type: String, default: '' },
      // Places customers come from, comma-separated, e.g. "Lalitpur, Kathmandu, Bhaktapur"
      areasServed: { type: String, default: '' }
    },
    // Real business photos (Admin > Gallery): shown on the Gallery and About pages and given to Google
    gallery: {
      type: [{
        url: { type: String, required: true },
        caption: { type: String, default: '' },
        captionNe: { type: String, default: '' },
        // What the photo shows, for people who cannot see it and for Google Images
        alt: { type: String, default: '' },
        altNe: { type: String, default: '' },
        kind: { type: String, enum: ['shop', 'counter', 'xrf', 'team', 'events', 'certificates', 'other'], default: 'shop' }
      }],
      default: []
    },
    // Internal: the starting FAQs have been loaded once (see controllers/faqController.js)
    faqsSeeded: { type: Boolean, default: false, select: false },
    // WhatsApp numbers (+977...) that get an alert for each new website booking or enquiry.
    // Not public: only read with .select('+whatsappStaffNumbers')
    whatsappStaffNumbers: { type: [String], default: [], select: false },
    // WhatsApp numbers (+977...) of the director and admins who get the daily report at 8:00 AM
    whatsappSummaryNumbers: { type: [String], default: [], select: false },
    // Which approved template each automatic WhatsApp message uses, e.g. { appointment_confirmed: 427 }.
    // Set in Admin > WhatsApp > Templates; a key that is missing here falls back to .env, 0 means off.
    whatsappTemplateIds: { type: Map, of: Number, default: undefined },
    // Which WhatsApp notifications are on, per moment and side, e.g. { cancelled: { customer: true, staff: false } }.
    // Missing values use the defaults in utils/whatsapp.js (EVENTS). Set in Admin > WhatsApp > Notifications.
    whatsappNotify: { type: mongoose.Schema.Types.Mixed, default: undefined, select: false },
    // Admin numbers and the alerts each one gets ({ name, phone: '+977...', alerts: ['booking_web', ...] }).
    // Once saved this replaces whatsappStaffNumbers and whatsappSummaryNumbers. Not public.
    whatsappAdminRecipients: {
      type: [{ _id: false, name: { type: String, default: '' }, phone: { type: String, required: true }, alerts: { type: [String], default: [] } }],
      default: undefined,
      select: false
    },
    defaultCurrency: { type: String, default: 'NPR' },
    paymentMethods: { type: String, default: 'Bank Transfer & Account Payee Cheque (No cash payments)' },
    marqueeNotice: {
      type: String,
      default: 'Live gold & silver rates updated daily. German XRF purity testing at every branch.'
    },
    disclaimer: {
      type: String,
      default: 'Published reference market prices follow Federation of Nepal Gold and Silver Dealers Association (FENEGOSIDA) benchmarks. Kubera buyback rates are set by calibrated German XRF testing, with payment by bank transfer.'
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model('Setting', settingSchema);
