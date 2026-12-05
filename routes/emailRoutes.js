const express = require('express');
const router = express.Router();
const { getEmailSettings, updateEmailSettings, sendTestEmail, getEmailLogs } = require('../controllers/emailController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

// Notification emails: who receives what (SuperAdmin only)
const superadmin = [authenticateToken, authorize(ROLES.SUPERADMIN)];

router.get('/settings', ...superadmin, getEmailSettings);
router.put('/settings', ...superadmin, updateEmailSettings);
router.post('/test', ...superadmin, sendTestEmail);
router.get('/logs', ...superadmin, getEmailLogs);

module.exports = router;
