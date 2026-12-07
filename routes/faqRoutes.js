const express = require('express');
const router = express.Router();
const { getPublicFaqs, getAllFaqs, createFaq, updateFaq, deleteFaq, reorderFaqs } = require('../controllers/faqController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

const staff = [authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN)];

router.get('/', getPublicFaqs);
router.get('/admin/all', ...staff, getAllFaqs);
router.put('/reorder', ...staff, reorderFaqs);
router.post('/', ...staff, createFaq);
router.put('/:id', ...staff, updateFaq);
router.delete('/:id', ...staff, deleteFaq);

module.exports = router;
