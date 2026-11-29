const router = require('express').Router();
const { list, summary, categories, create, update, remove, bulkRemove } = require('../controllers/productController');
const { verifyToken } = require('../middleware/auth');
const { requirePemilik } = require('../middleware/rbac');
const { validateBody, validateParams, validateQuery } = require('../middleware/validate');
const {
  bulkDeleteSchema,
  listProductsQuerySchema,
  productIdParamSchema,
} = require('../validators/productValidator');

router.use(verifyToken);

// Rute spesifik harus sebelum rute dengan :id
router.get('/summary', summary);
router.get('/categories', categories);

router.get('/', validateQuery(listProductsQuerySchema), list);
router.post('/bulk-delete', requirePemilik, validateBody(bulkDeleteSchema), bulkRemove);
router.post('/', requirePemilik, create);
router.put('/:id', requirePemilik, validateParams(productIdParamSchema), update);
router.delete('/:id', requirePemilik, validateParams(productIdParamSchema), remove);

module.exports = router;
