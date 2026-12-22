const mongoose = require('mongoose');

// Where staff dragged the text block, in percent of the free space (0 = left/top, 100 = right/bottom)
const textPoint = new mongoose.Schema({
  x: { type: Number, min: 0, max: 100, required: true },
  y: { type: Number, min: 0, max: 100, required: true },
}, { _id: false });

// Crop for one device: zoom in percent (100 = whole slide filled) and which part is shown
// (0 = left/top edge, 100 = right/bottom edge)
const cropPoint = new mongoose.Schema({
  zoom: { type: Number, min: 100, max: 300, required: true },
  x: { type: Number, min: 0, max: 100, required: true },
  y: { type: Number, min: 0, max: 100, required: true },
}, { _id: false });

// Text box size for one device, in percent of the slide's width and height
const framePoint = new mongoose.Schema({
  w: { type: Number, min: 25, max: 100, required: true },
  h: { type: Number, min: 10, max: 100, required: true },
}, { _id: false });

// Size of each text and button in percent (null = 100, standard), the same on every device.
// Groups multiply the single items: text (all text), buttons (whole buttons), buttonText (the words
// on every button). Each button has its own size and its own text size (<key>Text).
const ELEMENT_SIZE_KEYS = [
  'text', 'badge', 'title', 'subtitle', 'highlight', 'caption',
  'buttons', 'buttonText',
  ...['own', 'sellGold', 'sellSilver', 'rates', 'book', 'branches', 'contact'].flatMap((k) => [k, `${k}Text`]),
];
// Buttons a device does not show, and the most rows of buttons it allows (null = standard: 2 on
// computers and tablets, 3 on phones); extra buttons are then hidden automatically (HeroSlider)
const BUTTON_IDS = ['own', 'sellGold', 'sellSilver', 'rates', 'book', 'branches', 'contact'];
const hiddenList = { type: [{ type: String, enum: BUTTON_IDS }], default: [] };

// Own words for a button (empty = the standard words)
const buttonLabels = new mongoose.Schema(
  Object.fromEntries(BUTTON_IDS.filter((k) => k !== 'own').map((k) => [k, { type: String, trim: true, maxlength: 40, default: '' }])),
  { _id: false },
);

const elementSizes = new mongoose.Schema(
  Object.fromEntries(ELEMENT_SIZE_KEYS.map((k) => [k, { type: Number, min: 50, max: 200, default: null }])),
  { _id: false },
);

const bannerSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Please add a banner title'],
      trim: true
    },
    subtitle: {
      type: String,
      trim: true,
      default: ''
    },
    badgeText: {
      type: String,
      trim: true,
      default: 'Today Exclusive'
    },
    imageUrl: {
      type: String,
      required: [true, 'Please provide an image URL'],
      trim: true
    },
    // Announcement layout: a highlighted line (e.g. a name, shown large in gold) and a caption under it
    highlight: {
      type: String,
      trim: true,
      default: ''
    },
    caption: {
      type: String,
      trim: true,
      default: ''
    },
    // 'dimmed': photo faded behind the text. 'full': designed artwork (e.g. brand ambassador)
    // shown at full brightness, anchored right, with the text kept on the left. 'cutout': a person
    // or object on a transparent background (PNG/WebP), standing on the right over the navy.
    imageStyle: {
      type: String,
      enum: ['dimmed', 'full', 'cutout'],
      default: 'dimmed'
    },
    // Motion: '' = none, 'ribbon' = gold ribbons sweep in and drift, the picture rises in and the
    // text appears line by line (still for visitors who ask for reduced motion)
    // Holographic motions for full-image slides, fitted to the picture's pose: 'halo' (orbit of light,
    // Everest emblem, rings from joined hands), 'summit' (mountain wireframe, altitude, rising light), 'scan'
    // (XRF readout from a pointing finger), 'vault' (secure-payment hologram over an open palm),
    // 'margin' (the ribbon motion plus a 3% hologram over the 3% slide's jewellery box)
    motion: { type: String, enum: ['', 'ribbon', 'margin', 'halo', 'summit', 'scan', 'vault'], default: '' },
    // Optional per-device images: empty = use imageUrl
    imageUrlTablet: { type: String, trim: true, default: '' },
    imageUrlMobile: { type: String, trim: true, default: '' },
    // Optional layout; empty = the standard layout
    imageFocus: { type: String, enum: ['', 'left', 'center', 'right'], default: '' },
    textPosition: { type: String, enum: ['', 'center', 'right'], default: '' },
    textVertical: { type: String, enum: ['', 'top', 'bottom'], default: '' },
    buttons: { type: String, enum: ['', 'own', 'none'], default: '' },
    // Image visibility in percent (null = standard) and how strongly the image fades into the navy
    imageOpacity: { type: Number, min: 10, max: 100, default: null },
    overlay: { type: String, enum: ['', 'none', 'light', 'strong'], default: '' },
    // Optional schedule: shown only from startsAt until endsAt
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    // Seconds on screen (null = standard 12)
    durationSec: { type: Number, min: 4, max: 30, default: null },
    // Dragged text position per device; null = the standard layout on that device
    textPos: {
      desktop: { type: textPoint, default: null },
      tablet: { type: textPoint, default: null },
      phone: { type: textPoint, default: null },
    },
    // Dragged position of the button group per device; null = the buttons stay under the text
    buttonPos: {
      desktop: { type: textPoint, default: null },
      tablet: { type: textPoint, default: null },
      phone: { type: textPoint, default: null },
    },
    hiddenButtons: { desktop: hiddenList, tablet: hiddenList, phone: hiddenList },
    buttonRows: {
      desktop: { type: Number, min: 1, max: 6, default: null },
      tablet: { type: Number, min: 1, max: 6, default: null },
      phone: { type: Number, min: 1, max: 6, default: null },
    },
    // Button look: '' = standard boxes, 'pill' = rounded pills with gold outlines; one button per
    // line per device; own words per button
    buttonStyle: { type: String, enum: ['', 'pill'], default: '' },
    buttonStack: {
      desktop: { type: Boolean, default: false },
      tablet: { type: Boolean, default: false },
      phone: { type: Boolean, default: false },
    },
    buttonLabels: { type: buttonLabels, default: null },
    // Full image on tablets and phones: '' = picture above the text, 'behind' = behind it
    smallLayout: {
      desktop: { type: String, enum: ['', 'behind'], default: '' },
      tablet: { type: String, enum: ['', 'behind'], default: '' },
      phone: { type: String, enum: ['', 'behind'], default: '' },
    },
    // Gold line under the title; hide the "Exact purity. Maximum value." pill
    titleLine: { type: String, enum: ['', 'gold'], default: '' },
    showSlogan: { type: String, enum: ['', 'hide'], default: '' },
    // Text block size per device in percent (null = 100, the standard size)
    textScale: {
      desktop: { type: Number, min: 50, max: 200, default: null },
      tablet: { type: Number, min: 50, max: 200, default: null },
      phone: { type: Number, min: 50, max: 200, default: null },
    },
    // Slide height per device in pixels (null = standard: 520 phone, 560 tablet, 620 computer)
    heroHeight: {
      desktop: { type: Number, min: 300, max: 1000, default: null },
      tablet: { type: Number, min: 300, max: 1000, default: null },
      phone: { type: Number, min: 300, max: 1000, default: null },
    },
    // Text box width and height per device; null = sized to the text (standard)
    textFrame: {
      desktop: { type: framePoint, default: null },
      tablet: { type: framePoint, default: null },
      phone: { type: framePoint, default: null },
    },
    // Text colours from the site palette, and title size; empty = standard
    titleColor: { type: String, enum: ['', 'gold', 'goldLight', 'cream', 'navy'], default: '' },
    bodyColor: { type: String, enum: ['', 'white', 'gold', 'cream', 'navy'], default: '' },
    titleSize: { type: String, enum: ['', 'sm', 'lg'], default: '' },
    // Picture edits, applied when shown (the uploaded file is not changed); null/empty = standard
    imageCrop: {
      desktop: { type: cropPoint, default: null },
      tablet: { type: cropPoint, default: null },
      phone: { type: cropPoint, default: null },
    },
    imageFlip: { type: String, enum: ['', 'x', 'y', 'xy'], default: '' },
    imgBrightness: { type: Number, min: 50, max: 150, default: null },
    imgContrast: { type: Number, min: 50, max: 150, default: null },
    imgSaturate: { type: Number, min: 0, max: 200, default: null },
    imgWarmth: { type: Number, min: 0, max: 100, default: null },
    imgBlur: { type: Number, min: 0, max: 10, default: null },
    // Text style; empty = standard
    titleFont: { type: String, enum: ['', 'serif'], default: '' },
    titleWeight: { type: String, enum: ['', 'bold', 'medium'], default: '' },
    titleItalic: { type: String, enum: ['', 'italic'], default: '' },
    titleCase: { type: String, enum: ['', 'upper', 'capitalize', 'none'], default: '' },
    titleSpacing: { type: String, enum: ['', 'normal', 'wide'], default: '' },
    bodySize: { type: String, enum: ['', 'sm', 'lg'], default: '' },
    textShadow: { type: String, enum: ['', 'soft', 'strong'], default: '' },
    textBox: { type: String, enum: ['', 'dark', 'glass'], default: '' },
    elementSizes: { type: elementSizes, default: null },
    ctaText: {
      type: String,
      default: 'Check Live Rates'
    },
    ctaLink: {
      type: String,
      default: '/live-rates'
    },
    order: {
      type: Number,
      default: 0
    },
    isActive: {
      type: Boolean,
      default: true
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  },
  {
    timestamps: true
  }
);

bannerSchema.index({ order: 1, isActive: 1 });

module.exports = mongoose.model('Banner', bannerSchema);
module.exports.ELEMENT_SIZE_KEYS = ELEMENT_SIZE_KEYS;
module.exports.BUTTON_IDS = BUTTON_IDS;
