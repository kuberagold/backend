/**
 * Nepal Bullion Market Standard Constants
 */
module.exports = {
  GOLD_TYPES: [
    { code: '24K', name: 'Chhapawal Gold (छापावाल सुन)', purity: '99.9%' },
    { code: '22K', name: 'Tejabi Gold (तेजाबी सुन)', purity: '91.6%' },
    { code: '18K', name: '18K Gold (१८ क्यारेट सुन)', purity: '75.0%' },
    { code: 'Silver', name: 'Pure Silver (चाँदी ९९९)', purity: '99.9%' }
  ],
  WEIGHT_UNITS: ['tola', 'gram', '10gram', 'lal', 'sovereign'],
  CONVERSIONS: {
    // In Nepal Bullion Market: 1 Tola = 11.6638 grams
    tolaToGrams: 11.6638,
    // 10 Grams standard
    tenGrams: 10.0,
    // 1 Tola = 10 Lal (1 Lal = 1.16638 grams)
    lalToGrams: 1.16638,
    // 1 Sovereign / Pavan = 8 grams
    sovereignToGrams: 8.0,
    // 1 Ounce = 31.1035 grams
    troyOunceToGrams: 31.1035
  },
  DEFAULT_CURRENCY: 'NPR',
  INQUIRY_TYPES: ['exchange', 'sell', 'buy'],
  // pending -> contacted / confirmed -> completed; or cancelled / no_show (appointment not attended)
  INQUIRY_STATUSES: ['pending', 'contacted', 'confirmed', 'completed', 'cancelled', 'no_show'],
  NEPAL_TIMEZONE: 'Asia/Kathmandu',
  BLOG_STATUSES: ['draft', 'published'],
  MAX_DAILY_APPOINTMENTS: 14,
  // Weekdays with no appointments (0 = Sunday … 6 = Saturday), e.g. [6] to close Saturdays.
  // Empty: appointments every day. Keep in step with frontend/src/utils/openDays.js.
  CLOSED_WEEKDAYS: [],
  // Single dates with no appointments (YYYY-MM-DD, Nepal date), e.g. a holiday or a day the counter is shut.
  // Keep in step with CLOSED_DATES in frontend/src/utils/openDays.js.
  CLOSED_DATES: ['2026-12-26'],
  // Shorter appointment hours on some weekdays: only the slots inside [from, to] are offered.
  // Saturday: 11:00 AM to 4:00 PM. Keep in step with frontend/src/utils/openDays.js.
  DAY_APPOINTMENT_HOURS: { 6: ['11:00 AM', '4:00 PM'] },
  APPOINTMENT_TIME_SLOTS: [
    '11:00 AM - 11:30 AM',
    '11:30 AM - 12:00 PM',
    '12:00 PM - 12:30 PM',
    '12:30 PM - 01:00 PM',
    '01:00 PM - 01:30 PM',
    '01:30 PM - 02:00 PM',
    '02:00 PM - 02:30 PM',
    '02:30 PM - 03:00 PM',
    '03:00 PM - 03:30 PM',
    '03:30 PM - 04:00 PM',
    '04:00 PM - 04:30 PM',
    '04:30 PM - 05:00 PM',
    '05:00 PM - 05:30 PM',
    '05:30 PM - 06:00 PM'
  ]
};
