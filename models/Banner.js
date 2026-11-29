const mongoose = require('mongoose');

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
    // shown at full brightness, anchored right, with the text kept on the left.
    imageStyle: {
      type: String,
      enum: ['dimmed', 'full'],
      default: 'dimmed'
    },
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
