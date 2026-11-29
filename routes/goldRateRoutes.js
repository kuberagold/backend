const express = require('express');
const router = express.Router();
const {
  getLatestRates,
  getRateHistory,
  updateDailyRate,
  calculateExchangeValue
} = require('../controllers/goldRateController');
const {
  getInternationalHistory,
  listManualPrices,
  setManualPrice,
  deleteManualPrice
} = require('../controllers/intlGoldController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

// Public endpoints
router.get('/latest', getLatestRates);
router.get('/history', getRateHistory);
router.get('/international', getInternationalHistory);
router.post('/calculate', calculateExchangeValue);

// Daily gold price update - restricted to Admin and SuperAdmin
router.post(
  '/daily-update',
  authenticateToken,
  authorize(ROLES.ADMIN, ROLES.SUPERADMIN),
  updateDailyRate
);

// International gold price entered by hand (overrides the market feed for that day)
const adminOnly = [authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN)];
router.get('/international/manual', ...adminOnly, listManualPrices);
router.post('/international/manual', ...adminOnly, setManualPrice);
router.delete('/international/manual/:day', ...adminOnly, deleteManualPrice);

module.exports = router;
