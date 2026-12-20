const db = require('../config/database');
const { success, fail } = require('../utils/response');
const { resolveMonth } = require('../utils/period');

// DAYOFWEEK MySQL: 1 = Minggu ... 7 = Sabtu
const DAY_NAMES = ['', 'Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const rupiah = (value) => `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;

// Insight bisnis hasil olahan data transaksi.
// Saat ini dihitung internal Express. Nanti bisa diganti panggil engine Data Science
// lewat env DS_SERVICE_URL tanpa mengubah kontrak response.

const insights = async (req, res) => {
  try {
    const query = req.validatedQuery || req.query;
    const range = resolveMonth(query.month);

    const [topRows] = await db.execute(
      `SELECT ti.product_name_snapshot AS name,
              SUM(ti.quantity) AS qty,
              SUM(ti.subtotal_sales) AS penjualan
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE t.created_at >= ? AND t.created_at < ? AND t.status = 'active'
       GROUP BY ti.product_id, ti.product_name_snapshot
       ORDER BY qty DESC, penjualan DESC
       LIMIT 1`,
      [range.start, range.end]
    );
    const top = topRows[0];

    const [dayRows] = await db.execute(
      `SELECT DAYOFWEEK(created_at) AS day_index, COUNT(*) AS transaksi
       FROM transactions
       WHERE created_at >= ? AND created_at < ? AND status = 'active'
       GROUP BY DAYOFWEEK(created_at)
       ORDER BY transaksi DESC, day_index ASC
       LIMIT 1`,
      [range.start, range.end]
    );
    const busiest = dayRows[0];

    const [marginRows] = await db.execute(
      `SELECT name, ((selling_price - cost_price) / selling_price) AS margin
       FROM products
       WHERE is_active = 1 AND selling_price > 0
       ORDER BY margin ASC
       LIMIT 1`
    );
    const lowMargin = marginRows[0];

    const result = [];

    result.push(
      top
        ? {
            id: 'ins_01',
            type: 'produk',
            title: 'Produk Terlaris Bulan Ini',
            description: `${top.name} terjual ${Number(top.qty)} unit dan menyumbang ${rupiah(top.penjualan)} dari total penjualan.`,
            metric: `${Number(top.qty)} unit terjual`,
          }
        : {
            id: 'ins_01',
            type: 'produk',
            title: 'Produk Terlaris Bulan Ini',
            description: 'Belum ada transaksi pada bulan ini.',
            metric: '0 unit terjual',
          }
    );

    result.push(
      busiest
        ? {
            id: 'ins_02',
            type: 'waktu',
            title: 'Hari Penjualan Paling Ramai',
            description: `${DAY_NAMES[Number(busiest.day_index)]} mencatat ${Number(busiest.transaksi)} transaksi pada bulan ini.`,
            metric: DAY_NAMES[Number(busiest.day_index)],
          }
        : {
            id: 'ins_02',
            type: 'waktu',
            title: 'Hari Penjualan Paling Ramai',
            description: 'Belum ada transaksi pada bulan ini.',
            metric: '-',
          }
    );

    result.push(
      lowMargin
        ? {
            id: 'ins_03',
            type: 'rekomendasi',
            title: 'Rekomendasi Penyesuaian Harga',
            description: `${lowMargin.name} memiliki margin laba paling tipis (${Math.round(Number(lowMargin.margin) * 100)}%). Pertimbangkan meninjau harga jualnya.`,
            metric: `Margin ${Math.round(Number(lowMargin.margin) * 100)}%`,
          }
        : {
            id: 'ins_03',
            type: 'rekomendasi',
            title: 'Rekomendasi Penyesuaian Harga',
            description: 'Belum ada produk aktif untuk dianalisis.',
            metric: '-',
          }
    );

    return success(res, {
      generatedAt: new Date().toISOString(),
      source: 'data-science-engine',
      insights: result,
    });
  } catch (error) {
    console.error('[analyticsController.insights]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

/**
 * Prediksi penjualan 7 hari ke depan via Data Science API (Vercel).
 * Backend ambil data transaksi dari MySQL, kirim ke DS API, balas ke FE.
 * FE tidak pernah menyentuh DS API langsung.
 */
const prediksi = async (req, res) => {
  try {
    const query = req.validatedQuery || req.query;
    const range = resolveMonth(query.month);

    const [rows] = await db.execute(
      `SELECT
         ti.transaction_id,
         t.created_at AS tanggal,
         ti.product_name_snapshot AS nama,
         p.category AS kategori,
         ti.quantity AS qty,
         ti.subtotal_cost AS modal,
         ti.subtotal_sales AS penjualan,
         (ti.subtotal_sales - ti.subtotal_cost) AS keuntungan
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       LEFT JOIN products p ON p.id = ti.product_id
       WHERE t.status = 'active'
         AND t.created_at >= ?
         AND t.created_at < DATE_ADD(?, INTERVAL 1 MONTH)`,
      [range.start, range.start]
    );

    const data = rows.map((r) => ({
      transactionId: r.transactionId,
      tanggal: r.tanggal,
      nama: r.nama,
      kategori: r.kategori,
      qty: r.qty,
      modal: r.modal,
      penjualan: r.penjualan,
      keuntungan: r.keuntungan,
    }));

    const dsUrl = process.env.DS_SERVICE_URL;
    const dsKey = process.env.DS_API_KEY;
    if (!dsUrl) {
      return fail(res, 503, 'DS_SERVICE_URL belum dikonfigurasi di backend.');
    }
    if (!dsKey) {
      return fail(res, 503, 'DS_API_KEY belum dikonfigurasi di backend.');
    }

    const resp = await fetch(`${dsUrl}/api/predict?month=${range.month}&model=pola_hari`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-DS-Key': dsKey,
      },
      body: JSON.stringify({ data }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return fail(res, resp.status, `Gagal memanggil layanan prediksi: ${errText}`);
    }

    const hasil = await resp.json();

    return success(res, {
      generatedAt: new Date().toISOString(),
      source: 'data-science-api',
      month: range.month,
      ...hasil.data,
    });
  } catch (error) {
    console.error('[analyticsController.prediksi]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

module.exports = { insights, prediksi };
