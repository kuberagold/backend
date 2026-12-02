const express = require('express');
const router = express.Router();
const { listKeys, createKey, setKeyActive, deleteKey } = require('../controllers/apiKeyController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

// Only the superadmin decides who may use the price API
router.use(authenticateToken, authorize(ROLES.SUPERADMIN));

router.get('/', listKeys);
router.post('/', createKey);
router.put('/:id', setKeyActive);
router.delete('/:id', deleteKey);

module.exports = router;
