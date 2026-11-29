const router = require('express').Router();
const { insights } = require('../controllers/analyticsController');
const { verifyToken } = require('../middleware/auth');
const { requirePemilik } = require('../middleware/rbac');
const { validateQuery } = require('../middleware/validate');
const { monthFilterQuerySchema } = require('../validators/dashboardValidator');

router.use(verifyToken, requirePemilik);

router.get('/insights', validateQuery(monthFilterQuerySchema), insights);

module.exports = router;
