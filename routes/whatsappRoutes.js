// WhatsApp module (admin inbox). Paths as in "WhatsApp Module API Documentation";
// staff only: admin and superadmin (the docs' ADMIN_ROLES_GROUP).
const express = require('express');
const router = express.Router();
const c = require('../controllers/whatsappController');
const t = require('../controllers/whatsappTemplatesController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

const staff = [authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN)];
const superadmin = [authenticateToken, authorize(ROLES.SUPERADMIN)];

router.get('/status', ...staff, c.getStatus);

// Templates (create, edit, delete and choosing them for the automatic messages: superadmin)
router.get('/templates', ...staff, t.listTemplates);
router.post('/templates', ...superadmin, t.createTemplate);
router.put('/templates/:id', ...superadmin, t.updateTemplate);
router.post('/templates/:id/link', ...superadmin, t.linkTemplate);
router.delete('/templates/:id', ...superadmin, t.deleteTemplate);
router.put('/template-map', ...superadmin, t.setTemplateMap);
// Sending an approved template, campaigns and delivery logs
router.post('/campaigns', ...staff, t.createCampaign);
router.get('/campaigns', ...staff, t.listCampaigns);
router.get('/campaigns/:id/logs', ...staff, t.campaignLogs);
router.get('/delivery-logs', ...staff, t.deliveryLogs);
router.post('/delivery-sync', ...staff, t.syncDelivery);
// Which messages go to customers and admins (and to which admin numbers)
router.get('/notifications', ...staff, c.getNotifications);
router.put('/notifications', ...superadmin, c.setNotifications);
// Daily report for the director and admins
router.get('/daily-report', ...staff, c.getDailyReport);
router.post('/daily-report/send', ...superadmin, c.sendDailyReportNow);
router.post('/send-message', ...staff, c.sendMessage);
router.get('/users', ...staff, c.getUsers);
router.get('/messages-summary', ...staff, c.getSummary);
router.post('/messages/mark-read', ...staff, c.markRead);
router.get('/messages/:phoneNumber', ...staff, c.getMessages);
router.get('/assistants', ...staff, c.getAssistants);
router.put('/audiences/:audienceId/assign-assistant', ...staff, c.assignAssistant);
router.get('/reminders', ...staff, c.getReminders);
router.post('/reminders', ...staff, c.createReminder);
router.patch('/reminders/:id', ...staff, c.updateReminder);
router.delete('/reminders/:id', ...staff, c.deleteReminder);

module.exports = router;
