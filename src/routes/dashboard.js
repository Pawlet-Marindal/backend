const router = require('express').Router();
const { summary, trend, report } = require('../controllers/dashboardController');
const { verifyToken } = require('../middleware/auth');
const { requirePemilik } = require('../middleware/rbac');
const { validateQuery } = require('../middleware/validate');
const { monthFilterQuerySchema } = require('../validators/dashboardValidator');

router.use(verifyToken, requirePemilik);

router.get('/summary', validateQuery(monthFilterQuerySchema), summary);
router.get('/trend', validateQuery(monthFilterQuerySchema), trend);
router.get('/report', validateQuery(monthFilterQuerySchema), report);

module.exports = router;
