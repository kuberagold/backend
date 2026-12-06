const express = require('express');
const router = express.Router();
const { getEmailSettings, updateEmailSettings, sendTestEmail, getEmailLogs, runDailySummary, sendSummaryNowHandler } = require('../controllers/emailController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

// Notification emails: who receives what (SuperAdmin only)
const superadmin = [authenticateToken, authorize(ROLES.SUPERADMIN)];

// Daily summary timer (Vercel cron); sends at most once a day
router.get('/daily-summary/run', runDailySummary);

router.get('/settings', ...superadmin, getEmailSettings);
router.put('/settings', ...superadmin, updateEmailSettings);
router.post('/test', ...superadmin, sendTestEmail);
router.get('/logs', ...superadmin, getEmailLogs);
router.post('/daily-summary/send', ...superadmin, sendSummaryNowHandler);

module.exports = router;
