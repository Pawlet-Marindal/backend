const db = require('../config/database');
const { success, fail } = require('../utils/response');
const { validateProduct, validateBulkDelete } = require('../validators/productValidator');

const DEFAULT_CATEGORIES = [
  'Makanan Kucing',
  'Obat Kucing',
  'Aksesoris Kucing',
  'Perawatan Kucing',
  'Makanan Anjing',
];

// Gunakan snake_case agar sesuai dengan frontend:
const mapProduct = (row) => ({
  id: String(row.id),
  kode: row.sku,
  nama: row.name,
  kategori: row.category,
  hargaModal: Number(row.cost_price),
  hargaJual: Number(row.selling_price),
  stok: Number(row.stock),
  imageUrl: row.image_url || '',
  createdAt: new Date(row.created_at).toISOString(),
});

const percentChange = (current, previous) => {
  const c = Number(current) || 0;
  const p = Number(previous) || 0;
  if (p === 0) return c === 0 ? 0 : 100;
  return ((c - p) / Math.abs(p)) * 100;
};

// Daftar produk: search, filter kategori, pagination (limit bisa "all"). 
const list = async (req, res) => {
  try {
    const query = req.validatedQuery || req.query;
    const search = String(query.search || '').trim();
    const kategori = String(query.category || query.kategori || '').trim();
    const rawLimit = String(query.limit ?? '');
    const all = rawLimit.toLowerCase() === 'all';
    const requestedLimit = all ? 0 : Math.max(1, parseInt(rawLimit, 10) || 10);
    const requestedPage = Math.max(1, parseInt(query.page, 10) || 1);

    const where = ['is_active = TRUE'];
    const params = [];

    if (kategori) {
      where.push(`category = $${params.length + 1}`);
      params.push(kategori);
    }
    if (search) {
      const n = params.length + 1;
      where.push(`(name ILIKE $${n} OR sku ILIKE $${n + 1} OR category ILIKE $${n + 2})`);
      const term = `%${search}%`;
      params.push(term, term, term);
    }

    const whereSql = where.join(' AND ');
    const { rows: totalRows } = await db.query(
      `SELECT COUNT(*) AS total FROM products WHERE ${whereSql}`,
      params
    );

    const total = Number(totalRows[0].total);
    const totalPages = Math.max(1, Math.ceil(total / (all ? Math.max(total, 1) : requestedLimit)));
    const page = all ? 1 : Math.min(requestedPage, totalPages);
    const limit = all ? Math.max(total, 1) : requestedLimit;
    const offset = (page - 1) * limit;

    const { rows } = await db.query(
      `SELECT id, sku, name, category, cost_price, selling_price, stock, image_url, created_at
       FROM products
       WHERE ${whereSql}
       ORDER BY created_at DESC, id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    return success(
      res,
      rows.map(mapProduct),
      200,
      { page, limit, total: Number(total), totalPages }
    );
  } catch (error) {
    console.error('[productController.list]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

// Ringkasan produk untuk kartu KPI halaman Produk. 
const summary = async (req, res) => {
  try {
    const { rows: productRows } = await db.query(
      'SELECT COUNT(*) AS "totalProduk", COALESCE(SUM(stock), 0) AS "totalStok" FROM products WHERE is_active = TRUE'
    );
    const productStat = productRows[0];

    const { rows: newRows } = await db.query(
      "SELECT COUNT(*) AS total FROM products WHERE is_active = TRUE AND created_at >= NOW() - INTERVAL '7 days'"
    );
    const newProducts = Number(newRows[0].total);

    const { rows: soldRows } = await db.query(
      `SELECT COALESCE(SUM(ti.quantity), 0) AS sold, COUNT(DISTINCT t.id) AS buyers
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE t.created_at >= NOW() - INTERVAL '7 days' AND t.status = 'active'`
    );
    const soldCurrent = Number(soldRows[0].sold);
    const buyersCurrent = Number(soldRows[0].buyers);

    const { rows: prevRows } = await db.query(
      `SELECT COALESCE(SUM(ti.quantity), 0) AS sold, COUNT(DISTINCT t.id) AS buyers
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE t.created_at >= NOW() - INTERVAL '14 days'
         AND t.created_at < NOW() - INTERVAL '7 days'
         AND t.status = 'active'`
    );
    const soldPrevious = Number(prevRows[0].sold);
    const buyersPrevious = Number(prevRows[0].buyers);

    const totalProduk = Number(productStat.totalProduk);
    const totalStok = Number(productStat.totalStok);

    return success(res, {
      totalProduk,
      totalProdukChange: percentChange(totalProduk, totalProduk - newProducts),
      totalStok,
      totalStokChange: percentChange(totalStok, totalStok + soldCurrent),
      stokTerjual: soldCurrent,
      stokTerjualChange: percentChange(soldCurrent, soldPrevious),
      pembeli: buyersCurrent,
      pembeliChange: percentChange(buyersCurrent, buyersPrevious),
    });
  } catch (error) {
    console.error('[productController.summary]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

// Daftar kategori unik (default kategori + kategori yang dipakai produk). 
const categories = async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT DISTINCT category FROM products WHERE is_active = TRUE ORDER BY category ASC'
    );
    const used = rows.map((row) => row.category).filter(Boolean);
    return success(res, [...new Set([...DEFAULT_CATEGORIES, ...used])]);
  } catch (error) {
    console.error('[productController.categories]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

// Buat produk baru. Kode (sku) dibuat otomatis: PRD-001, PRD-002, ... 
const create = async (req, res) => {
  const { error, value } = validateProduct(req.body);
  if (error) {
    return fail(res, 422, 'Validasi data gagal. Periksa kembali isian formulir Anda.', error);
  }

  const connection = await db.connect();
  try {
    await connection.query('BEGIN');

    const { rows: seqRows } = await connection.query(
      "SELECT MAX(SUBSTRING(sku FROM 5)::INTEGER) AS max_seq FROM products WHERE sku LIKE 'PRD-%'"
    );
    const nextSeq = Number(seqRows[0]?.max_seq || 0) + 1;
    const sku = `PRD-${String(nextSeq).padStart(3, '0')}`;

    const { rows: inserted } = await connection.query(
      `INSERT INTO products (sku, name, category, cost_price, selling_price, stock, image_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [sku, value.nama, value.kategori, value.hargaModal, value.hargaJual, value.stok, value.imageUrl || '']
    );

    await connection.query('COMMIT');

    const { rows } = await connection.query(
      `SELECT id, sku, name, category, cost_price, selling_price, stock, image_url, created_at
       FROM products WHERE id = $1`,
      [inserted[0].id]
    );

    return success(res, mapProduct(rows[0]), 201);
  } catch (error) {
    await connection.query('ROLLBACK');
    console.error('[productController.create]', error);
    return fail(res, 500, 'Gagal menyimpan produk. Silakan coba lagi.');
  } finally {
    connection.release();
  }
};

// Ubah produk berdasarkan id. 
const update = async (req, res) => {
  const { error, value } = validateProduct(req.body);
  if (error) {
    return fail(res, 422, 'Validasi data gagal. Periksa kembali isian formulir Anda.', error);
  }

  try {
    const { id } = req.validatedParams || req.params;
    const { rows: existing } = await db.query(
      'SELECT id FROM products WHERE id = $1 AND is_active = TRUE',
      [id]
    );
    if (!existing.length) {
      return fail(res, 404, 'Produk tidak ditemukan.');
    }

    await db.query(
      `UPDATE products
       SET name = $1, category = $2, cost_price = $3, selling_price = $4, stock = $5, image_url = $6
       WHERE id = $7`,
      [
        value.nama,
        value.kategori,
        value.hargaModal,
        value.hargaJual,
        value.stok,
        value.imageUrl || '',
        id,
      ]
    );

    const { rows } = await db.query(
      `SELECT id, sku, name, category, cost_price, selling_price, stock, image_url, created_at
       FROM products WHERE id = $1`,
      [id]
    );

    return success(res, mapProduct(rows[0]), 200);
  } catch (error) {
    console.error('[productController.update]', error);
    return fail(res, 500, 'Gagal mengubah produk. Silakan coba lagi.');
  }
};

// Hapus satu produk. Snapshot di riwayat transaksi tetap aman. 
const remove = async (req, res) => {
  try {
    const { id } = req.validatedParams || req.params;
    const result = await db.query('DELETE FROM products WHERE id = $1', [id]);
    if (!result.rowCount) {
      return fail(res, 404, 'Produk tidak ditemukan.');
    }
    return success(res, { deleted: result.rowCount }, 200);
  } catch (error) {
    console.error('[productController.remove]', error);
    return fail(res, 500, 'Gagal menghapus produk. Silakan coba lagi.');
  }
};

// Hapus banyak produk sekaligus (dipakai fitur bulk delete frontend). 
const bulkRemove = async (req, res) => {
  let payload = req.validatedBody;
  if (!payload) {
    const { error, value } = validateBulkDelete(req.body);
    if (error) {
      return fail(res, 422, 'Validasi data gagal. Periksa kembali isian formulir Anda.', error);
    }
    payload = value;
  }

  const cleanIds = [...new Set(payload.ids.map((item) => String(item).trim()))];

  try {
    const placeholders = cleanIds.map((_, index) => `$${index + 1}`).join(',');
    const result = await db.query(
      `DELETE FROM products WHERE id IN (${placeholders})`,
      cleanIds
    );
    return success(res, { deleted: result.rowCount }, 200);
  } catch (error) {
    console.error('[productController.bulkRemove]', error);
    return fail(res, 500, 'Gagal menghapus produk. Silakan coba lagi.');
  }
};

module.exports = { list, summary, categories, create, update, remove, bulkRemove };
