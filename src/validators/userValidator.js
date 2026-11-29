const Joi = require('joi');
const {
  idParamSchema,
  pageQueryRule,
  limitQueryRule,
  searchQueryRule,
} = require('./common');

const namaRule = Joi.string().trim().min(2).max(100).required().messages({
  'string.empty': 'Nama wajib diisi.',
  'string.min': 'Nama minimal 2 karakter.',
  'string.max': 'Nama maksimal 100 karakter.',
  'any.required': 'Nama wajib diisi.',
});

const emailRule = Joi.string().trim().email().max(150).required().messages({
  'string.empty': 'Email wajib diisi.',
  'string.email': 'Format email tidak valid.',
  'string.max': 'Email maksimal 150 karakter.',
  'any.required': 'Email wajib diisi.',
});

const roleRule = Joi.string().valid('Pemilik', 'Karyawan').required().messages({
  'any.only': 'Peran harus Pemilik atau Karyawan.',
  'any.required': 'Peran wajib dipilih.',
});

const statusRule = Joi.string().valid('Aktif', 'Nonaktif').default('Aktif').messages({
  'any.only': 'Status harus Aktif atau Nonaktif.',
});

const avatarRule = Joi.string().max(4000000).allow('', null).optional().messages({
  'string.base': 'Format foto profil tidak valid.',
  'string.max': 'Ukuran foto profil terlalu besar.',
});

const createUserSchema = Joi.object({
  nama: namaRule,
  email: emailRule,
  role: roleRule,
  status: statusRule,
  password: Joi.string().min(6).max(128).required().messages({
    'string.empty': 'Password wajib diisi.',
    'string.min': 'Password minimal 6 karakter.',
    'string.max': 'Password maksimal 128 karakter.',
    'any.required': 'Password wajib diisi.',
  }),
  avatar: avatarRule,
});

const updateUserSchema = Joi.object({
  nama: namaRule,
  email: emailRule,
  role: roleRule,
  status: statusRule,
  password: Joi.string().min(6).max(128).allow('', null).optional().messages({
    'string.min': 'Password baru minimal 6 karakter.',
    'string.max': 'Password maksimal 128 karakter.',
  }),
  avatar: avatarRule,
});

const updateProfileSchema = Joi.object({
  nama: namaRule,
  email: emailRule,
  avatar: avatarRule,
});

const userIdParamSchema = idParamSchema('ID pengguna');

const listUsersQuerySchema = Joi.object({
  search: searchQueryRule,
  role: Joi.string().trim().valid('Pemilik', 'Karyawan', '').optional().messages({
    'any.only': 'Peran harus Pemilik atau Karyawan.',
  }),
  status: Joi.string().trim().valid('Aktif', 'Nonaktif', '').optional().messages({
    'any.only': 'Status harus Aktif atau Nonaktif.',
  }),
  page: pageQueryRule,
  limit: limitQueryRule(1000),
  sort: Joi.string().trim().valid('nama', 'email', 'role', 'status', 'createdAt', '').optional().messages({
    'any.only': 'Kolom pengurutan tidak valid.',
  }),
  order: Joi.string().trim().valid('asc', 'desc', '').insensitive().optional().messages({
    'any.only': 'Arah pengurutan harus asc atau desc.',
  }),
});

const validate = (schema, payload) => {
  const { error, value } = schema.validate(payload || {}, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (!error) return { value };

  const errors = {};
  error.details.forEach((detail) => {
    const field = detail.path[0] || 'body';
    if (!errors[field]) errors[field] = detail.message;
  });

  return { error: errors };
};

module.exports = {
  createUserSchema,
  updateUserSchema,
  updateProfileSchema,
  userIdParamSchema,
  listUsersQuerySchema,
  validateCreateUser: (payload) => validate(createUserSchema, payload),
  validateUpdateUser: (payload) => validate(updateUserSchema, payload),
  validateUpdateProfile: (payload) => validate(updateProfileSchema, payload),
};
