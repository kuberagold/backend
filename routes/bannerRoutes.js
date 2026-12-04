const express = require('express');
const router = express.Router();
const {
  getPublicBanners,
  getAllBannersAdmin,
  createBanner,
  updateBanner,
  uploadBannerImage,
  deleteBanner
} = require('../controllers/bannerController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');
const { MAX_BYTES } = require('../utils/noticeFiles');

// Public route for landing page banners
router.get('/', getPublicBanners);

// Protected routes for managing banners
router.get('/admin/all', authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN), getAllBannersAdmin);
// Raw image bytes; the server checks what the file really is
router.post('/upload', authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN), express.raw({ type: () => true, limit: MAX_BYTES }), uploadBannerImage);
router.post('/', authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN), createBanner);
router.put('/:id', authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN), updateBanner);
router.delete('/:id', authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN), deleteBanner);

module.exports = router;
