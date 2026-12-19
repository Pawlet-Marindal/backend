const router = require('express').Router();
const { insights, prediksi } = require('../controllers/analyticsController');
const { verifyToken } = require('../middleware/auth');
const { requirePemilik } = require('../middleware/rbac');
const { validateQuery } = require('../middleware/validate');
const { monthFilterQuerySchema } = require('../validators/dashboardValidator');

router.use(verifyToken, requirePemilik);

router.get('/insights', validateQuery(monthFilterQuerySchema), insights);
router.get('/prediksi', validateQuery(monthFilterQuerySchema), prediksi);

module.exports = router;
