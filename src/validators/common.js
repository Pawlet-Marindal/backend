const Joi = require('joi');

const positiveIdRule = (label = 'ID') =>
  Joi.string()
    .trim()
    .pattern(/^[1-9]\d*$/)
    .required()
    .messages({
      'string.empty': `${label} wajib diisi.`,
      'string.pattern.base': `${label} harus berupa bilangan bulat positif.`,
      'any.required': `${label} wajib diisi.`,
    });

const optionalPositiveIdRule = (label = 'ID') =>
  Joi.string()
    .trim()
    .pattern(/^[1-9]\d*$/)
    .allow('')
    .optional()
    .messages({
      'string.pattern.base': `${label} harus berupa bilangan bulat positif.`,
    });

// Transaksi dapat diakses dengan numeric ID maupun transaction_code (mis. TRX-0001).
const transactionIdRule = Joi.string()
  .trim()
  .max(50)
  .pattern(/^([1-9]\d*|TRX-[A-Za-z0-9-]+)$/)
  .required()
  .messages({
    'string.empty': 'ID transaksi wajib diisi.',
    'string.max': 'ID transaksi maksimal 50 karakter.',
    'string.pattern.base': 'Format ID transaksi tidak valid.',
    'any.required': 'ID transaksi wajib diisi.',
  });

const monthQueryRule = Joi.string()
  .trim()
  .pattern(/^\d{4}-(0[1-9]|1[0-2])$/)
  .allow('')
  .optional()
  .messages({
    'string.pattern.base': 'Format bulan harus YYYY-MM (contoh: 2026-11).',
  });

const pageQueryRule = Joi.alternatives()
  .try(Joi.valid(''), Joi.number().integer().positive())
  .optional()
  .messages({
    'alternatives.match': 'Halaman harus berupa bilangan bulat positif.',
  });

const limitQueryRule = (max = 1000) =>
  Joi.alternatives()
    .try(
      Joi.valid(''),
      Joi.string().trim().valid('all').insensitive(),
      Joi.number().integer().min(1).max(max)
    )
    .optional()
    .messages({
      'alternatives.match': `Batas data harus berupa bilangan bulat 1 sampai ${max} atau "all".`,
    });

const numericLimitQueryRule = (max = 100) =>
  Joi.alternatives()
    .try(Joi.valid(''), Joi.number().integer().min(1).max(max))
    .optional()
    .messages({
      'alternatives.match': `Batas data harus berupa bilangan bulat 1 sampai ${max}.`,
    });

const searchQueryRule = Joi.string()
  .trim()
  .max(100)
  .allow('')
  .optional()
  .messages({
    'string.max': 'Kata kunci pencarian maksimal 100 karakter.',
  });

const idParamSchema = (label = 'ID') =>
  Joi.object({
    id: positiveIdRule(label),
  });

module.exports = {
  positiveIdRule,
  optionalPositiveIdRule,
  transactionIdRule,
  monthQueryRule,
  pageQueryRule,
  limitQueryRule,
  numericLimitQueryRule,
  searchQueryRule,
  idParamSchema,
};
