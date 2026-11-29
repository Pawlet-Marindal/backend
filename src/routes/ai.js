const router = require('express').Router();
const { history, send } = require('../controllers/aiController');
const { verifyToken } = require('../middleware/auth');
const { validateQuery } = require('../middleware/validate');
const { chatHistoryQuerySchema } = require('../validators/aiValidator');

router.use(verifyToken);

router.get('/chat/history', validateQuery(chatHistoryQuerySchema), history);
router.post('/chat', send);

module.exports = router;
