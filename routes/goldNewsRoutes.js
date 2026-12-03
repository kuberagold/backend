const express = require('express');
const router = express.Router();
const { getNews, getNewsAdmin, setNewsSwitch, setNewsHidden } = require('../controllers/goldNewsController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { ROLES } = require('../config/roles');

router.get('/', getNews);

router.use('/admin', authenticateToken, authorize(ROLES.ADMIN, ROLES.SUPERADMIN));
router.get('/admin', getNewsAdmin);
router.put('/admin/switch', setNewsSwitch);
router.put('/admin/:id', setNewsHidden);

module.exports = router;
