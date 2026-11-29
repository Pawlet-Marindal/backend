const router = require('express').Router();
const { create, list, getById, remove, returnItem } = require('../controllers/transactionController');
const { verifyToken } = require('../middleware/auth');
const { requirePemilik } = require('../middleware/rbac');
const { validateParams, validateQuery } = require('../middleware/validate');
const {
  listTransactionsQuerySchema,
  transactionIdParamSchema,
  transactionItemParamsSchema,
} = require('../validators/transactionValidator');

router.use(verifyToken);

router.get('/', validateQuery(listTransactionsQuerySchema), list);
router.get('/:id', validateParams(transactionIdParamSchema), getById);
router.post('/', create);
router.delete('/:id/items/:itemId', requirePemilik, validateParams(transactionItemParamsSchema), returnItem);
router.delete('/:id', requirePemilik, validateParams(transactionIdParamSchema), remove);

module.exports = router;
