const express = require('express');
const router = express.Router();

const authRoutes = require('./authRoutes');
const goldRateRoutes = require('./goldRateRoutes');
const bannerRoutes = require('./bannerRoutes');
const blogRoutes = require('./blogRoutes');
const inquiryRoutes = require('./inquiryRoutes');
const userRoutes = require('./userRoutes');
const settingRoutes = require('./settingRoutes');
const branchRoutes = require('./branchRoutes');
const noticeRoutes = require('./noticeRoutes');
const analyticsRoutes = require('./analyticsRoutes');
const apiKeyRoutes = require('./apiKeyRoutes');
const goldNewsRoutes = require('./goldNewsRoutes');
const emailRoutes = require('./emailRoutes');
const blocklistRoutes = require('./blocklistRoutes');
const faqRoutes = require('./faqRoutes');
const reviewRoutes = require('./reviewRoutes');
const whatsappRoutes = require('./whatsappRoutes');
const webhookRoutes = require('./webhookRoutes');

// Mount routes
router.use('/auth', authRoutes);
router.use('/gold-rates', goldRateRoutes);
router.use('/banners', bannerRoutes);
router.use('/blogs', blogRoutes);
router.use('/inquiries', inquiryRoutes);
router.use('/users', userRoutes);
router.use('/settings', settingRoutes);
router.use('/branches', branchRoutes);
router.use('/notices', noticeRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/api-keys', apiKeyRoutes);
router.use('/gold-news', goldNewsRoutes);
router.use('/email', emailRoutes);
router.use('/blocklist', blocklistRoutes);
router.use('/faqs', faqRoutes);
router.use('/reviews', reviewRoutes);
router.use('/whatsapp', whatsappRoutes);
router.use('/webhooks', webhookRoutes);

module.exports = router;
