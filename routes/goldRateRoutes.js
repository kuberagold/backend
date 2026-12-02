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
const { fetchRateNow, getAutoUpdate, setAutoUpdate, tick } = require('../controllers/rateAutoUpdateController');
const { getPrice } = require('../controllers/priceApiController');
const { requireApiKey } = require('../middleware/apiKeyMiddleware');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

// Gold and silver prices for other systems: needs an API key made by the superadmin
router.get('/price', requireApiKey, getPrice);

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

// Automatic FENEGOSIDA update: tick for timers (public), switch and status for staff
router.get('/auto-update/tick', tick);
router.get('/auto-update/fetch', ...adminOnly, fetchRateNow);
router.get('/auto-update', ...adminOnly, getAutoUpdate);
router.put('/auto-update', ...adminOnly, setAutoUpdate);

module.exports = router;
