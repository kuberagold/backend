const express = require('express');
const router = express.Router();
const { getPublicReviews, getAllReviews, createReview, updateReview, deleteReview } = require('../controllers/reviewController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

const staff = [authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN)];

router.get('/', getPublicReviews);
router.get('/admin/all', ...staff, getAllReviews);
router.post('/', ...staff, createReview);
router.put('/:id', ...staff, updateReview);
router.delete('/:id', ...staff, deleteReview);

module.exports = router;
