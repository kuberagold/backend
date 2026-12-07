// WhatsApp module (admin inbox). Paths as in "WhatsApp Module API Documentation";
// staff only: admin and superadmin (the docs' ADMIN_ROLES_GROUP).
const express = require('express');
const router = express.Router();
const c = require('../controllers/whatsappController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

const staff = [authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN)];
const superadmin = [authenticateToken, authorize(ROLES.SUPERADMIN)];

router.get('/status', ...staff, c.getStatus);
router.put('/staff-numbers', ...superadmin, c.setStaffNumbers);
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
