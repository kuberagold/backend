const express = require('express');
const router = express.Router();
const { getPublicSettings, updateSettings, updateGallery, getBranches } = require('../controllers/settingController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

// Public configuration
router.get('/', getPublicSettings);
router.get('/branches', getBranches);

// Business photos (Admin > Gallery)
router.put('/gallery', authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN), updateGallery);

// Settings update (SuperAdmin only)
router.put('/', authenticateToken, authorize(ROLES.SUPERADMIN), updateSettings);

module.exports = router;
