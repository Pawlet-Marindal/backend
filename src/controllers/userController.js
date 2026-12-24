const bcrypt = require('bcryptjs');
const db = require('../config/database');
const { success, fail } = require('../utils/response');
const {
  validateCreateUser,
  validateUpdateUser,
  validateUpdateProfile,
} = require('../validators/userValidator');

const mapUser = (row) => ({
  id: String(row.id),
  nama: row.name,
  email: row.email,
  role: row.role,
  avatar: row.avatar_url || null,
  status: row.is_active ? 'Aktif' : 'Nonaktif',
  ...(row.created_at ? { createdAt: new Date(row.created_at).toISOString() } : {}),
});

const SORT_COLUMNS = {
  nama: 'name',
  email: 'email',
  role: 'role',
  status: 'is_active',
  createdAt: 'created_at',
};

const list = async (req, res) => {
  try {
    const query = req.validatedQuery || req.query;
    const search = String(query.search || '').trim();
    const role = String(query.role || '').trim();
    const status = String(query.status || '').trim();
    const sortKey = SORT_COLUMNS[query.sort] || 'created_at';
    const orderDir = String(query.order || '').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

    const where = [];
    const params = [];

    if (search) {
      where.push(`(name ILIKE $${params.length + 1} OR email ILIKE $${params.length + 2} OR role ILIKE $${params.length + 3})`);
      const term = `%${search}%`;
      params.push(term, term, term);
    }
    if (role) {
      where.push(`role = $${params.length + 1}`);
      params.push(role);
    }
    if (status) {
      where.push(`is_active = $${params.length + 1}`);
      params.push(status === 'Aktif');
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const hasPagination =
      (query.page !== undefined && query.page !== '') ||
      (query.limit !== undefined && query.limit !== '');

    if (!hasPagination) {
      const { rows } = await db.query(
        `SELECT id, name, email, role, avatar_url, is_active, created_at
         FROM users
         ${whereSql}
         ORDER BY ${sortKey} ${orderDir}, id ASC`,
        params
      );
      return success(res, rows.map(mapUser), 200);
    }

    const rawLimit = String(query.limit ?? '');
    const all = rawLimit.toLowerCase() === 'all';
    const requestedLimit = all ? 0 : Math.max(1, parseInt(rawLimit, 10) || 10);
    const requestedPage = Math.max(1, parseInt(query.page, 10) || 1);

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) AS total FROM users ${whereSql}`,
      params
    );

    const total = Number(countRows[0].total);
    const totalPages = Math.max(1, Math.ceil(total / (all ? Math.max(total, 1) : requestedLimit)));
    const page = all ? 1 : Math.min(requestedPage, totalPages);
    const limit = all ? Math.max(total, 1) : requestedLimit;
    const offset = (page - 1) * limit;

    const { rows } = await db.query(
      `SELECT id, name, email, role, avatar_url, is_active, created_at
       FROM users
       ${whereSql}
       ORDER BY ${sortKey} ${orderDir}, id ASC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    return success(res, rows.map(mapUser), 200, {
      page,
      limit,
      total: Number(total),
      totalPages,
    });
  } catch (error) {
    console.error('[userController.list]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

const create = async (req, res) => {
  const { error, value } = validateCreateUser(req.body);
  if (error) {
    return fail(res, 422, 'Data pengguna belum valid.', error);
  }

  try {
    const email = value.email.toLowerCase();
    const { rows: existing } = await db.query(
      'SELECT id FROM users WHERE email = $1 LIMIT 1',
      [email]
    );
    if (existing.length) {
      return fail(res, 422, 'Email sudah digunakan.', { email: 'Email sudah digunakan.' });
    }

    const passwordHash = await bcrypt.hash(value.password, 10);
    const isActive = value.status !== 'Nonaktif';
    const avatarUrl = value.avatar ? String(value.avatar) : null;

    const { rows: inserted } = await db.query(
      `INSERT INTO users (name, email, password_hash, role, avatar_url, is_active)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [value.nama, email, passwordHash, value.role, avatarUrl, isActive]
    );

    const { rows } = await db.query(
      'SELECT id, name, email, role, avatar_url, is_active, created_at FROM users WHERE id = $1 LIMIT 1',
      [inserted[0].id]
    );

    return success(res, mapUser(rows[0]), 201);
  } catch (error) {
    if (error.code === '23505') {
      return fail(res, 422, 'Email sudah digunakan.', { email: 'Email sudah digunakan.' });
    }
    console.error('[userController.create]', error);
    return fail(res, 500, 'Gagal menambahkan pengguna. Silakan coba lagi.');
  }
};

const update = async (req, res) => {
  const { error, value } = validateUpdateUser(req.body);
  if (error) {
    return fail(res, 422, 'Data pengguna belum valid.', error);
  }

  try {
    const { id } = req.validatedParams || req.params;
    const { rows: targetRows } = await db.query(
      'SELECT id, name, email, role, avatar_url, is_active, created_at FROM users WHERE id = $1 LIMIT 1',
      [id]
    );
    const target = targetRows[0];
    if (!target) {
      return fail(res, 404, 'Pengguna tidak ditemukan.');
    }

    const email = value.email.toLowerCase();
    const { rows: dupRows } = await db.query(
      'SELECT id FROM users WHERE email = $1 AND id <> $2 LIMIT 1',
      [email, target.id]
    );
    if (dupRows.length) {
      return fail(res, 422, 'Email sudah digunakan.', { email: 'Email sudah digunakan.' });
    }

    const isActive = value.status !== 'Nonaktif';
    const losesOwner =
      target.role === 'Pemilik' &&
      Boolean(target.is_active) &&
      (value.role !== 'Pemilik' || !isActive);

    if (losesOwner) {
      const { rows: countRows } = await db.query(
        "SELECT COUNT(*) AS total FROM users WHERE role = 'Pemilik' AND is_active = TRUE"
      );
      const total = countRows[0].total;
      if (Number(total) <= 1) {
        return fail(res, 409, 'Tidak dapat mengubah satu-satunya Pemilik Usaha aktif.');
      }
    }

    const fields = ['name = $1', 'email = $2', 'role = $3', 'is_active = $4'];
    const params = [value.nama, email, value.role, isActive];

    if (value.avatar !== undefined) {
      fields.push(`avatar_url = $${params.length + 1}`);
      params.push(value.avatar ? String(value.avatar) : null);
    }

    if (value.password) {
      fields.push(`password_hash = $${params.length + 1}`);
      params.push(await bcrypt.hash(value.password, 10));
    }

    params.push(target.id);
    await db.query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${params.length}`, params);

    const { rows } = await db.query(
      'SELECT id, name, email, role, avatar_url, is_active, created_at FROM users WHERE id = $1 LIMIT 1',
      [target.id]
    );

    return success(res, mapUser(rows[0]), 200);
  } catch (error) {
    if (error.code === '23505') {
      return fail(res, 422, 'Email sudah digunakan.', { email: 'Email sudah digunakan.' });
    }
    console.error('[userController.update]', error);
    return fail(res, 500, 'Gagal memperbarui pengguna. Silakan coba lagi.');
  }
};

const remove = async (req, res) => {
  try {
    const { id } = req.validatedParams || req.params;
    if (String(id) === String(req.user.id)) {
      return fail(res, 409, 'Anda tidak dapat menghapus akun Anda sendiri.');
    }

    const { rows: targetRows } = await db.query(
      'SELECT id, role, is_active FROM users WHERE id = $1 LIMIT 1',
      [id]
    );
    const target = targetRows[0];
    if (!target) {
      return fail(res, 404, 'Pengguna tidak ditemukan.');
    }

    if (target.role === 'Pemilik' && target.is_active) {
      const { rows: countRows } = await db.query(
        "SELECT COUNT(*) AS total FROM users WHERE role = 'Pemilik' AND is_active = TRUE"
      );
      const total = countRows[0].total;
      if (Number(total) <= 1) {
        return fail(res, 409, 'Tidak dapat menghapus satu-satunya Pemilik Usaha aktif.');
      }
    }

    const result = await db.query('DELETE FROM users WHERE id = $1', [target.id]);
    if (!result.rowCount) {
      return fail(res, 404, 'Pengguna tidak ditemukan.');
    }

    return success(res, { deleted: result.rowCount }, 200);
  } catch (error) {
    if (error.code === '23503') {
      return fail(
        res,
        409,
        'Pengguna memiliki riwayat transaksi sehingga tidak dapat dihapus permanen. Ubah status akun menjadi Nonaktif.'
      );
    }
    console.error('[userController.remove]', error);
    return fail(res, 500, 'Gagal menghapus pengguna. Silakan coba lagi.');
  }
};

const updateMe = async (req, res) => {
  const { error, value } = validateUpdateProfile(req.body);
  if (error) {
    return fail(res, 422, 'Data profil belum valid.', error);
  }

  try {
    const email = value.email.toLowerCase();
    const { rows: dupRows } = await db.query(
      'SELECT id FROM users WHERE email = $1 AND id <> $2 LIMIT 1',
      [email, req.user.id]
    );
    if (dupRows.length) {
      return fail(res, 422, 'Email sudah digunakan.', { email: 'Email sudah digunakan.' });
    }

    const fields = ['name = $1', 'email = $2'];
    const params = [value.nama, email];

    if (value.avatar !== undefined) {
      fields.push(`avatar_url = $${params.length + 1}`);
      params.push(value.avatar ? String(value.avatar) : null);
    }

    params.push(req.user.id);
    await db.query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${params.length}`, params);

    const { rows } = await db.query(
      'SELECT id, name, email, role, avatar_url, is_active, created_at FROM users WHERE id = $1 LIMIT 1',
      [req.user.id]
    );
    if (!rows.length) {
      return fail(res, 404, 'Akun tidak ditemukan.');
    }

    return success(res, mapUser(rows[0]), 200);
  } catch (error) {
    if (error.code === '23505') {
      return fail(res, 422, 'Email sudah digunakan.', { email: 'Email sudah digunakan.' });
    }
    console.error('[userController.updateMe]', error);
    return fail(res, 500, 'Gagal memperbarui profil akun. Silakan coba lagi.');
  }
};

module.exports = { mapUser, list, create, update, remove, updateMe };
