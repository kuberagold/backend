const express = require('express');
const router = express.Router();
const { listBlocked, addBlocked, removeBlocked } = require('../controllers/blocklistController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

// Staff only: senders blocked from the public enquiry / appointment form
router.use(authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN));
router.get('/', listBlocked);
router.post('/', addBlocked);
router.delete('/:id', removeBlocked);

module.exports = router;
