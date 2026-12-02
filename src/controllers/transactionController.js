const db = require('../config/database');
const { success, fail } = require('../utils/response');
const {
  validateTransaction,
  validateVoidTransaction,
  validateReturnItem,
} = require('../validators/transactionValidator');

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const toSqlUtc = (date) => date.toISOString().slice(0, 19).replace('T', ' ');

// Konversi filter bulan WIB ("YYYY-MM") ke rentang UTC untuk kolom created_at.
const wibMonthRangeUtc = (month) => {
  const [year, monthNumber] = month.split('-').map(Number);
  const startUtc = new Date(Date.UTC(year, monthNumber - 1, 1) - WIB_OFFSET_MS);
  const endUtc = new Date(Date.UTC(year, monthNumber, 1) - WIB_OFFSET_MS);
  return { start: toSqlUtc(startUtc), end: toSqlUtc(endUtc) };
};

const mapItem = (row) => ({
  productId: row.product_id != null ? String(row.product_id) : `deleted-${row.id}`,
  name: row.product_name_snapshot,
  hargaModal: Number(row.cost_price_snapshot),
  hargaJual: Number(row.selling_price_snapshot),
  qty: Number(row.quantity),
});

const mapTransaction = (row, items = []) => ({
  id: row.transaction_code,
  employeeId: String(row.employee_id),
  employeeName: row.employee_name,
  totalModal: Number(row.total_cost),
  totalPenjualan: Number(row.total_sales),
  keuntungan: Number(row.total_profit),
  createdAt: new Date(row.created_at).toISOString(),
  items,
});

// Ambil items banyak transaksi sekaligus lalu dikelompokkan per transaction_id. 
const loadItems = async (transactionIds) => {
  if (!transactionIds.length) return new Map();

  const placeholders = transactionIds.map(() => '?').join(',');
  const [rows] = await db.execute(
    `SELECT id, transaction_id, product_id, product_name_snapshot, cost_price_snapshot,
            selling_price_snapshot, quantity
     FROM transaction_items
     WHERE transaction_id IN (${placeholders})
     ORDER BY id ASC`,
    transactionIds
  );

  const grouped = new Map();
  rows.forEach((row) => {
    const key = String(row.transaction_id);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(mapItem(row));
  });
  return grouped;
};

// Buat nomor struk otomatis: TRX-0001, TRX-0002, ... 
const nextTransactionCode = async (connection) => {
  const [rows] = await connection.execute(
    "SELECT MAX(CAST(SUBSTRING(transaction_code, 5) AS UNSIGNED)) AS max_seq FROM transactions WHERE transaction_code LIKE 'TRX-%'"
  );
  return `TRX-${String(Number(rows[0]?.max_seq || 0) + 1).padStart(4, '0')}`;
};

const getActiveTransactionForUpdate = async (connection, idParam) => {
  const [rows] = await connection.execute(
    `SELECT t.id, t.transaction_code, t.employee_id, u.name AS employee_name,
            t.total_cost, t.total_sales, t.total_profit, t.created_at, t.status
     FROM transactions t
     JOIN users u ON u.id = t.employee_id
     WHERE (t.id = ? OR t.transaction_code = ?) AND t.status = 'active'
     LIMIT 1
     FOR UPDATE`,
    [idParam, idParam]
  );
  return rows[0] || null;
};

const insertAudit = async (connection, { transactionId, action, actorUserId, reason, details }) => {
  await connection.execute(
    `INSERT INTO transaction_audits (transaction_id, action, actor_user_id, reason, details)
     VALUES (?, ?, ?, ?, ?)`,
    [transactionId, action, actorUserId, reason || null, JSON.stringify(details || {})]
  );
};

const restoreProductStock = async (connection, productId, qty) => {
  if (!productId) return;
  await connection.execute('UPDATE products SET stock = stock + ? WHERE id = ?', [qty, productId]);
};

// Simpan transaksi kasir.
// ATURAN KRUSIAL: harga modal & harga jual diambil dari tabel products saat ini,
// lalu disimpan sebagai snapshot. Perubahan harga nanti tidak mengubah riwayat.
 
const create = async (req, res) => {
  const { error, value } = validateTransaction(req.body);
  if (error) {
    return fail(res, 422, 'Validasi data gagal. Periksa kembali isian formulir Anda.', error);
  }

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    // Gabungkan productId yang sama agar pengecekan stok tidak dobel.
    const qtyByProduct = new Map();
    value.items.forEach((item) => {
      const key = String(item.productId);
      qtyByProduct.set(key, (qtyByProduct.get(key) || 0) + Number(item.qty));
    });

    const productIds = [...qtyByProduct.keys()];
    const placeholders = productIds.map(() => '?').join(',');
    const [productRows] = await connection.execute(
      `SELECT id, name, cost_price, selling_price, stock
       FROM products
       WHERE id IN (${placeholders}) AND is_active = 1
       FOR UPDATE`,
      productIds
    );

    const productMap = new Map(productRows.map((row) => [String(row.id), row]));
    const items = [];
    const stockErrors = {};

    for (const [productId, qty] of qtyByProduct) {
      const product = productMap.get(productId);
      if (!product) {
        await connection.rollback();
        return fail(res, 404, 'Salah satu produk tidak ditemukan. Muat ulang halaman.');
      }
      if (qty > Number(product.stock)) {
        stockErrors[productId] = `Stok ${product.name} hanya tersedia ${product.stock}.`;
        continue;
      }

      // Snapshot harga diambil DARI DATABASE, bukan dari request client.
      items.push({
        productId,
        name: product.name,
        hargaModal: Number(product.cost_price),
        hargaJual: Number(product.selling_price),
        qty,
      });
    }

    if (Object.keys(stockErrors).length) {
      await connection.rollback();
      return fail(res, 422, Object.values(stockErrors)[0], stockErrors);
    }

    const totalModal = items.reduce((sum, item) => sum + item.hargaModal * item.qty, 0);
    const totalPenjualan = items.reduce((sum, item) => sum + item.hargaJual * item.qty, 0);
    const keuntungan = totalPenjualan - totalModal;
    const transactionCode = await nextTransactionCode(connection);

    const [result] = await connection.execute(
      `INSERT INTO transactions
        (transaction_code, employee_id, total_cost, total_sales, total_profit)
       VALUES (?, ?, ?, ?, ?)`,
      [transactionCode, req.user.id, totalModal, totalPenjualan, keuntungan]
    );
    const transactionId = result.insertId;

    for (const item of items) {
      await connection.execute(
        `INSERT INTO transaction_items
          (transaction_id, product_id, product_name_snapshot, cost_price_snapshot,
           selling_price_snapshot, quantity, subtotal_cost, subtotal_sales, subtotal_profit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          transactionId,
          item.productId,
          item.name,
          item.hargaModal,
          item.hargaJual,
          item.qty,
          item.hargaModal * item.qty,
          item.hargaJual * item.qty,
          (item.hargaJual - item.hargaModal) * item.qty,
        ]
      );

      await connection.execute(
        'UPDATE products SET stock = stock - ? WHERE id = ?',
        [item.qty, item.productId]
      );
    }

    const [employeeRows] = await connection.execute(
      'SELECT name FROM users WHERE id = ?',
      [req.user.id]
    );
    const [txRows] = await connection.execute(
      'SELECT created_at FROM transactions WHERE id = ?',
      [transactionId]
    );

    await connection.commit();

    return success(
      res,
      {
        id: transactionCode,
        employeeId: String(req.user.id),
        employeeName: employeeRows[0]?.name || '',
        totalModal,
        totalPenjualan,
        keuntungan,
        createdAt: new Date(txRows[0]?.created_at || Date.now()).toISOString(),
        items,
      },
      201
    );
  } catch (error) {
    await connection.rollback();
    console.error('[transactionController.create]', error);
    return fail(res, 500, 'Gagal menyimpan transaksi. Silakan coba lagi.');
  } finally {
    connection.release();
  }
};

// Riwayat transaksi: filter month, employeeId, search + pagination. 
const list = async (req, res) => {
  try {
    const query = req.validatedQuery || req.query;
    const month = String(query.month || '').trim();
    const employeeId = String(query.employeeId || '').trim();
    const search = String(query.search || '').trim().replace('#', '');
    const rawLimit = String(query.limit ?? '');
    const all = rawLimit.toLowerCase() === 'all';
    const requestedLimit = all ? 0 : Math.max(1, parseInt(rawLimit, 10) || 10);
    const requestedPage = Math.max(1, parseInt(query.page, 10) || 1);

    const where = ["t.status = 'active'"];
    const params = [];

    if (/^\d{4}-\d{2}$/.test(month)) {
      const range = wibMonthRangeUtc(month);
      where.push('t.created_at >= ? AND t.created_at < ?');
      params.push(range.start, range.end);
    }
    if (employeeId) {
      where.push('t.employee_id = ?');
      params.push(employeeId);
    }
    if (search) {
      where.push(
        `(t.transaction_code LIKE ? OR u.name LIKE ? OR EXISTS (
            SELECT 1 FROM transaction_items ti
            WHERE ti.transaction_id = t.id AND ti.product_name_snapshot LIKE ?
          ))`
      );
      const term = `%${search}%`;
      params.push(term, term, term);
    }

    const whereSql = where.join(' AND ');
    const [[{ total }]] = await db.execute(
      `SELECT COUNT(*) AS total
       FROM transactions t
       JOIN users u ON u.id = t.employee_id
       WHERE ${whereSql}`,
      params
    );

    const totalPages = Math.max(1, Math.ceil(total / (all ? Math.max(total, 1) : requestedLimit)));
    const page = all ? 1 : Math.min(requestedPage, totalPages);
    const limit = all ? Math.max(total, 1) : requestedLimit;
    const offset = (page - 1) * limit;

    const [rows] = await db.execute(
      `SELECT t.id, t.transaction_code, t.employee_id, u.name AS employee_name,
              t.total_cost, t.total_sales, t.total_profit, t.created_at
       FROM transactions t
       JOIN users u ON u.id = t.employee_id
       WHERE ${whereSql}
       ORDER BY t.created_at DESC, t.id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    const itemsByTransaction = await loadItems(rows.map((row) => row.id));

    return success(
      res,
      rows.map((row) => mapTransaction(row, itemsByTransaction.get(String(row.id)) || [])),
      200,
      { page, limit, total: Number(total), totalPages }
    );
  } catch (error) {
    console.error('[transactionController.list]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

// Detail satu transaksi (dipakai service frontend untuk fitur detail struk). 
const getById = async (req, res) => {
  try {
    const { id } = req.validatedParams || req.params;
    const [rows] = await db.execute(
      `SELECT t.id, t.transaction_code, t.employee_id, u.name AS employee_name,
              t.total_cost, t.total_sales, t.total_profit, t.created_at
       FROM transactions t
       JOIN users u ON u.id = t.employee_id
       WHERE (t.id = ? OR t.transaction_code = ?) AND t.status = 'active'
       LIMIT 1`,
      [id, id]
    );

    if (!rows.length) {
      return fail(res, 404, 'Transaksi tidak ditemukan.');
    }

    const itemsByTransaction = await loadItems([rows[0].id]);
    return success(res, mapTransaction(rows[0], itemsByTransaction.get(String(rows[0].id)) || []));
  } catch (error) {
    console.error('[transactionController.getById]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

const remove = async (req, res) => {
  const { error, value } = validateVoidTransaction(req.body);
  if (error) {
    return fail(res, 422, 'Data belum valid.', error);
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const { id } = req.validatedParams || req.params;
    const tx = await getActiveTransactionForUpdate(connection, id);
    if (!tx) {
      await connection.rollback();
      return fail(res, 404, 'Transaksi tidak ditemukan.');
    }

    const [items] = await connection.execute(
      `SELECT id, product_id, product_name_snapshot, cost_price_snapshot, selling_price_snapshot, quantity
       FROM transaction_items
       WHERE transaction_id = ?
       FOR UPDATE`,
      [tx.id]
    );

    for (const item of items) {
      await restoreProductStock(connection, item.product_id, Number(item.quantity));
    }

    const reason = value.reason ? String(value.reason).trim() : null;
    await connection.execute(
      `UPDATE transactions
       SET status = 'voided', voided_at = NOW(), voided_by = ?, void_reason = ?
       WHERE id = ?`,
      [req.user.id, reason, tx.id]
    );

    await insertAudit(connection, {
      transactionId: tx.id,
      action: 'VOID_TRANSACTION',
      actorUserId: req.user.id,
      reason,
      details: {
        transactionCode: tx.transaction_code,
        totalModal: Number(tx.total_cost),
        totalPenjualan: Number(tx.total_sales),
        keuntungan: Number(tx.total_profit),
        itemsCount: items.length,
      },
    });

    await connection.commit();
    return success(
      res,
      { transactionId: tx.transaction_code, voided: true },
      200,
      { message: 'Transaksi berhasil dihapus.' }
    );
  } catch (err) {
    await connection.rollback();
    console.error('[transactionController.remove]', err);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  } finally {
    connection.release();
  }
};

const returnItem = async (req, res) => {
  const { error, value } = validateReturnItem(req.body);
  if (error) {
    return fail(res, 422, 'Data belum valid.', error);
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const { id, itemId } = req.validatedParams || req.params;
    const tx = await getActiveTransactionForUpdate(connection, id);
    if (!tx) {
      await connection.rollback();
      return fail(res, 404, 'Transaksi tidak ditemukan.');
    }

    const [itemRows] = await connection.execute(
      `SELECT id, product_id, product_name_snapshot, cost_price_snapshot, selling_price_snapshot,
              quantity, subtotal_cost, subtotal_sales, subtotal_profit
       FROM transaction_items
       WHERE transaction_id = ? AND product_id = ?
       LIMIT 1
       FOR UPDATE`,
      [tx.id, itemId]
    );

    const item = itemRows[0];
    if (!item) {
      await connection.rollback();
      return fail(res, 404, 'Item pada transaksi tidak ditemukan.');
    }

    const currentQty = Number(item.quantity);
    const hasQty = value.quantity !== undefined && value.quantity !== null && value.quantity !== '';
    const returnQty = hasQty ? Number(value.quantity) : currentQty;
    if (!Number.isInteger(returnQty) || returnQty <= 0 || returnQty > currentQty) {
      await connection.rollback();
      return fail(res, 422, `Jumlah retur harus bilangan bulat 1 sampai ${currentQty}.`, {
        quantity: `Jumlah retur harus 1 sampai ${currentQty}.`,
      });
    }

    await restoreProductStock(connection, item.product_id, returnQty);

    const reason = value.reason ? String(value.reason).trim() : null;
    const before = {
      transaction: {
        totalModal: Number(tx.total_cost),
        totalPenjualan: Number(tx.total_sales),
        keuntungan: Number(tx.total_profit),
      },
      item: {
        productId: item.product_id ? String(item.product_id) : null,
        name: item.product_name_snapshot,
        qty: currentQty,
      },
    };

    if (returnQty === currentQty) {
      await connection.execute('DELETE FROM transaction_items WHERE id = ?', [item.id]);
    } else {
      const remainingQty = currentQty - returnQty;
      const cost = Number(item.cost_price_snapshot);
      const sell = Number(item.selling_price_snapshot);
      await connection.execute(
        `UPDATE transaction_items
         SET quantity = ?, subtotal_cost = ?, subtotal_sales = ?, subtotal_profit = ?
         WHERE id = ?`,
        [remainingQty, cost * remainingQty, sell * remainingQty, (sell - cost) * remainingQty, item.id]
      );
    }

    const [remainingRows] = await connection.execute(
      `SELECT id, product_id, product_name_snapshot, cost_price_snapshot, selling_price_snapshot,
              quantity, subtotal_cost, subtotal_sales, subtotal_profit
       FROM transaction_items
       WHERE transaction_id = ?
       ORDER BY id ASC`,
      [tx.id]
    );

    const voided = remainingRows.length === 0;
    let responseTransaction = null;

    if (voided) {
      await connection.execute(
        `UPDATE transactions
         SET status = 'voided', voided_at = NOW(), voided_by = ?, void_reason = ?
         WHERE id = ?`,
        [req.user.id, reason, tx.id]
      );
    } else {
      const totalModal = remainingRows.reduce((sum, row) => sum + Number(row.subtotal_cost), 0);
      const totalPenjualan = remainingRows.reduce((sum, row) => sum + Number(row.subtotal_sales), 0);
      const keuntungan = remainingRows.reduce((sum, row) => sum + Number(row.subtotal_profit), 0);

      await connection.execute(
        `UPDATE transactions
         SET total_cost = ?, total_sales = ?, total_profit = ?
         WHERE id = ?`,
        [totalModal, totalPenjualan, keuntungan, tx.id]
      );

      responseTransaction = mapTransaction(
        {
          ...tx,
          total_cost: totalModal,
          total_sales: totalPenjualan,
          total_profit: keuntungan,
        },
        remainingRows.map(mapItem)
      );
    }

    await insertAudit(connection, {
      transactionId: tx.id,
      action: 'RETURN_ITEM',
      actorUserId: req.user.id,
      reason,
      details: {
        transactionCode: tx.transaction_code,
        itemId: item.product_id ? String(item.product_id) : null,
        returnedQty: returnQty,
        voided,
        before,
        after: voided
          ? { transaction: { totalModal: 0, totalPenjualan: 0, keuntungan: 0 } }
          : {
              transaction: {
                totalModal: responseTransaction.totalModal,
                totalPenjualan: responseTransaction.totalPenjualan,
                keuntungan: responseTransaction.keuntungan,
              },
            },
      },
    });

    await connection.commit();
    return success(
      res,
      {
        transactionId: tx.transaction_code,
        itemId: item.product_id ? String(item.product_id) : String(req.params.itemId),
        returnedQty: returnQty,
        voided,
        transaction: responseTransaction,
      },
      200,
      {
        message: voided
          ? 'Item terakhir diretur, transaksi dihapus.'
          : 'Item berhasil diretur.',
      }
    );
  } catch (err) {
    await connection.rollback();
    console.error('[transactionController.returnItem]', err);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  } finally {
    connection.release();
  }
};

module.exports = { create, list, getById, remove, returnItem };
