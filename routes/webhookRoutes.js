// Public webhooks (the provider calls these, no login). See controllers/whatsappController.js.
// "whatapps" is the spelling in the WhatsApp module docs; "whatsapp" is accepted too.
const express = require('express');
const router = express.Router();
const { rateLimit } = require('express-rate-limit');
const { receiveWebhook } = require('../controllers/whatsappController');

const limiter = rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false });

router.post(['/whatapps', '/whatsapp'], limiter, receiveWebhook);

module.exports = router;
