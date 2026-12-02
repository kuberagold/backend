const express = require('express');
const router = express.Router();
const {
  trackVisit, getSummary, listVisits, getVisit, listAlerts, updateAlert, reviewAllAlerts,
} = require('../controllers/analyticsController');
const { runDueRateUpdate } = require('../controllers/rateAutoUpdateController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');
const { limiters } = require('../middleware/security');

const staff = [authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN)];

// Public: the website reports each page a visitor opens (which also starts a due FENEGOSIDA rate check)
router.post('/visit', limiters.track, runDueRateUpdate, trackVisit);

// Staff: visitors and unusual activity
router.get('/summary', ...staff, getSummary);
router.get('/visits', ...staff, listVisits);
router.get('/visits/:id', ...staff, getVisit);
router.get('/alerts', ...staff, listAlerts);
router.post('/alerts/review-all', ...staff, reviewAllAlerts);
router.put('/alerts/:id', ...staff, updateAlert);

module.exports = router;
