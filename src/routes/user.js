const router = require('express').Router();
const { list, create, update, remove, updateMe } = require('../controllers/userController');
const { changePassword } = require('../controllers/settingsController');
const { verifyToken } = require('../middleware/auth');
const { requirePemilik } = require('../middleware/rbac');
const { validateParams, validateQuery } = require('../middleware/validate');
const { listUsersQuerySchema, userIdParamSchema } = require('../validators/userValidator');

router.use(verifyToken);

// Rute /me harus didaftarkan sebelum /:id
router.put('/me', updateMe);
router.put('/me/password', changePassword);

router.get('/', requirePemilik, validateQuery(listUsersQuerySchema), list);
router.post('/', requirePemilik, create);
router.put('/:id', requirePemilik, validateParams(userIdParamSchema), update);
router.delete('/:id', requirePemilik, validateParams(userIdParamSchema), remove);

module.exports = router;
