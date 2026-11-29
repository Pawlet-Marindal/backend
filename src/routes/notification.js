const router = require('express').Router();
const { list, markAllRead, markRead } = require('../controllers/notificationController');
const { verifyToken } = require('../middleware/auth');
const { validateParams, validateQuery } = require('../middleware/validate');
const {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} = require('../validators/notificationValidator');

router.use(verifyToken);

router.get('/', validateQuery(listNotificationsQuerySchema), list);
router.post('/read-all', markAllRead);
router.post('/:id/read', validateParams(notificationIdParamSchema), markRead);

module.exports = router;
