const express = require('express');
const router = express.Router();
const { register, login, getMe, updateProfile, changePassword } = require('../controllers/authController');
const { limiters } = require('../middleware/security');
const { authenticateToken } = require('../middleware/authMiddleware');

router.post('/register', register);
router.post('/login', login);
router.get('/me', authenticateToken, getMe);
router.put('/profile', authenticateToken, updateProfile);
// Wrong current passwords count toward the same limit as failed logins
router.put('/password', limiters.login, authenticateToken, changePassword);

module.exports = router;
