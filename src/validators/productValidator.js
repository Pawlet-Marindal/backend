const Joi = require('joi');
const {
  idParamSchema,
  pageQueryRule,
  limitQueryRule,
  searchQueryRule,
} = require('./common');

const productSchema = Joi.object({
  nama: Joi.string().trim().min(2).max(100).required().messages({
    'string.empty': 'Nama wajib diisi.',
    'string.min': 'Nama minimal 2 karakter.',
    'string.max': 'Nama maksimal 100 karakter.',
    'any.required': 'Nama wajib diisi.',
  }),
  kategori: Joi.string().trim().required().messages({
    'string.empty': 'Kategori wajib diisi.',
    'any.required': 'Kategori wajib diisi.',
  }),
  hargaModal: Joi.number().positive().required().messages({
    'number.base': 'Harga modal harus berupa angka.',
    'number.positive': 'Harga modal harus lebih dari 0.',
    'any.required': 'Harga modal wajib diisi.',
  }),
  hargaJual: Joi.number().positive().required().messages({
    'number.base': 'Harga jual harus berupa angka.',
    'number.positive': 'Harga jual harus lebih dari 0.',
    'any.required': 'Harga jual wajib diisi.',
  }),
  stok: Joi.number().integer().min(0).required().messages({
    'number.base': 'Stok harus berupa angka.',
    'number.integer': 'Stok harus bilangan bulat.',
    'number.min': 'Stok tidak boleh negatif.',
    'any.required': 'Stok wajib diisi.',
  }),
  imageUrl: Joi.string().uri().allow('', null).optional().messages({
    'string.uri': 'Tautan gambar tidak valid.',
  }),
});

const bulkDeleteSchema = Joi.object({
  ids: Joi.array()
    .items(
      Joi.alternatives()
        .try(
          Joi.number().integer().positive(),
          Joi.string().trim().pattern(/^[1-9]\d*$/)
        )
        .messages({
          'alternatives.match': 'Setiap ID produk harus berupa bilangan bulat positif.',
        })
    )
    .min(1)
    .required()
    .messages({
      'array.base': 'Daftar ID produk harus berupa array.',
      'array.min': 'Pilih minimal satu produk.',
      'any.required': 'Pilih minimal satu produk.',
    }),
});

const listProductsQuerySchema = Joi.object({
  page: pageQueryRule,
  limit: limitQueryRule(1000),
  search: searchQueryRule,
  category: Joi.string().trim().max(100).allow('').optional().messages({
    'string.max': 'Kategori maksimal 100 karakter.',
  }),
  kategori: Joi.string().trim().max(100).allow('').optional().messages({
    'string.max': 'Kategori maksimal 100 karakter.',
  }),
});

const productIdParamSchema = idParamSchema('ID produk');

const validateSchema = (schema, payload) => {
  const { error, value } = schema.validate(payload || {}, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (!error) return { value };

  const errors = {};
  error.details.forEach((detail) => {
    const field = detail.path.length ? detail.path.join('.') : 'body';
    if (!errors[field]) errors[field] = detail.message;
  });

  return { error: errors };
};

// Validasi payload produk (POST & PUT).
const validateProduct = (payload) => validateSchema(productSchema, payload);
const validateBulkDelete = (payload) => validateSchema(bulkDeleteSchema, payload);

module.exports = {
  productSchema,
  bulkDeleteSchema,
  listProductsQuerySchema,
  productIdParamSchema,
  validateProduct,
  validateBulkDelete,
};
