const { fail } = require('../utils/response');

const formatJoiErrors = (error, fallbackField = 'body') => {
  const errors = {};
  error.details.forEach((detail) => {
    const field = detail.path.length ? detail.path.join('.') : fallbackField;
    if (!errors[field]) errors[field] = detail.message;
  });
  return errors;
};

const DEFAULT_MESSAGES = {
  body: 'Validasi data gagal. Periksa kembali isian formulir Anda.',
  query: 'Parameter pencarian atau filter tidak valid.',
  params: 'Parameter URL tidak valid.',
};

/**
 * Middleware validasi Joi generik yang aman untuk Express 5.
 * Di Express 5, req.query adalah getter read-only sehingga hasil validasi
 * disimpan di req.validatedQuery / req.validatedParams / req.validatedBody.
 */
const validateTarget = (schema, target = 'body', message) => (req, res, next) => {
  const source = req[target] && typeof req[target] === 'object' ? req[target] : {};
  const { error, value } = schema.validate(source, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return fail(res, 422, message || DEFAULT_MESSAGES[target], formatJoiErrors(error, target));
  }

  if (target === 'query') {
    req.validatedQuery = value;
  } else if (target === 'params') {
    req.validatedParams = value;
  } else {
    req.validatedBody = value;
  }

  return next();
};

const validateBody = (schema, message) => validateTarget(schema, 'body', message);
const validateQuery = (schema, message) => validateTarget(schema, 'query', message);
const validateParams = (schema, message) => validateTarget(schema, 'params', message);

module.exports = {
  formatJoiErrors,
  validateBody,
  validateQuery,
  validateParams,
};
