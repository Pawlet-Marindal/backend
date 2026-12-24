const db = require('../config/database');
const { success, fail } = require('../utils/response');
const { resolveMonth } = require('../utils/period');

// PostgreSQL DOW: 0 = Minggu ... 6 = Sabtu
const DAY_NAMES = ['', 'Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const rupiah = (value) => `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;

// Insight bisnis hasil olahan data transaksi.
// Utama: panggil Data Science API (/api/predict) lalu ubah hasil prediksi
// menjadi insight. Fallback: hitung internal Express jika DS tidak tersedia
// atau mengembalikan data kosong. Kontrak response tidak berubah.

const buildInsightsFromPrediksi = (hasil) => {
  const { prediksi = [], total_prediksi_7hari = 0, model } = hasil;
  const total7 = Math.round(Number(total_prediksi_7hari) || 0);

  // Insight 1: produk dengan prediksi qty tertinggi
  const produkMap = new Map();
  for (const p of prediksi) {
    const nama = p.produk ?? '-';
    produkMap.set(nama, (produkMap.get(nama) || 0) + Math.round(Number(p.prediksi_qty || 0) * 100) / 100);
  }
  let topProduk = { nama: '-', qty: 0 };
  for (const [nama, qty] of produkMap) {
    if (qty > topProduk.qty) topProduk = { nama, qty };
  }

  // Insight 2: hari dengan prediksi qty tertinggi
  const hariMap = new Map();
  for (const p of prediksi) {
    const tgl = p.tanggal ?? '-';
    hariMap.set(tgl, (hariMap.get(tgl) || 0) + Math.round(Number(p.prediksi_qty || 0) * 100) / 100);
  }
  let topHari = { tanggal: '-', qty: 0 };
  for (const [tgl, qty] of hariMap) {
    if (qty > topHari.qty) topHari = { tanggal: tgl, qty };
  }
  const hariNama =
    topHari.tanggal !== '-'
      ? DAY_NAMES[new Date(topHari.tanggal).getDay()] || '-'
      : '-';

  return [
    {
      id: 'ins_01',
      type: 'produk',
      title: 'Produk dengan Prediksi Tertinggi',
      description:
        topProduk.nama !== '-'
          ? `${topProduk.nama} diprediksi terjual ${Math.round(
              topProduk.qty
            )} unit dalam 7 hari ke depan.`
          : 'Belum ada data prediksi produk.',
      metric: `${Math.round(topProduk.qty)} unit prediksi`,
    },
    {
      id: 'ins_02',
      type: 'waktu',
      title: 'Hari Prediksi Paling Ramai',
      description:
        topHari.tanggal !== '-'
          ? `${hariNama} (${topHari.tanggal}) diprediksi paling ramai dengan ${Math.round(
              topHari.qty
            )} unit.`
          : 'Belum ada data prediksi waktu.',
      metric: hariNama !== '-' ? hariNama : '-',
    },
    {
      id: 'ins_03',
      type: 'rekomendasi',
      title: 'Rekomendasi Persiapan Stok',
      description: `Total prediksi ${total7} unit untuk 7 hari ke depan (model ${model}). Pastikan stok mencukupi untuk menghindari stockout.`,
      metric: `${total7} unit`,
    },
  ];
};

const buildInsightsInternal = (range) => {
  const result = [];
  const emptyProduk = {
    id: 'ins_01',
    type: 'produk',
    title: 'Produk Terlaris Bulan Ini',
    description: 'Belum ada transaksi pada bulan ini.',
    metric: '0 unit terjual',
  };
  const emptyWaktu = {
    id: 'ins_02',
    type: 'waktu',
    title: 'Hari Penjualan Paling Ramai',
    description: 'Belum ada transaksi pada bulan ini.',
    metric: '-',
  };
  const emptyRekomendasi = {
    id: 'ins_03',
    type: 'rekomendasi',
    title: 'Rekomendasi Penyesuaian Harga',
    description: 'Belum ada produk aktif untuk dianalisis.',
    metric: '-',
  };

  return db
    .query(
      `SELECT ti.product_name_snapshot AS name,
              SUM(ti.quantity) AS qty,
              SUM(ti.subtotal_sales) AS penjualan
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE t.created_at >= $1 AND t.created_at < $2 AND t.status = 'active'
       GROUP BY ti.product_id, ti.product_name_snapshot
       ORDER BY qty DESC, penjualan DESC
       LIMIT 1`,
      [range.start, range.end]
    )
    .then(({ rows: topRows }) => {
      const top = topRows[0];
      result.push(
        top
          ? {
              id: 'ins_01',
              type: 'produk',
              title: 'Produk Terlaris Bulan Ini',
              description: `${top.name} terjual ${Number(
                top.qty
              )} unit dan menyumbang ${rupiah(top.penjualan)} dari total penjualan.`,
              metric: `${Number(top.qty)} unit terjual`,
            }
          : emptyProduk
      );
      return db.query(
        `SELECT EXTRACT(DOW FROM created_at) + 1 AS day_index, COUNT(*) AS transaksi
         FROM transactions
         WHERE created_at >= $1 AND created_at < $2 AND status = 'active'
         GROUP BY EXTRACT(DOW FROM created_at) + 1
         ORDER BY transaksi DESC, day_index ASC
         LIMIT 1`,
        [range.start, range.end]
      );
    })
    .then(({ rows: dayRows }) => {
      const busiest = dayRows[0];
      result.push(
        busiest
          ? {
              id: 'ins_02',
              type: 'waktu',
              title: 'Hari Penjualan Paling Ramai',
              description: `${DAY_NAMES[
                Number(busiest.day_index)
              ]} mencatat ${Number(busiest.transaksi)} transaksi pada bulan ini.`,
              metric: DAY_NAMES[Number(busiest.day_index)],
            }
          : emptyWaktu
      );
      return db.query(
        `SELECT name, ((selling_price - cost_price) / selling_price) AS margin
         FROM products
         WHERE is_active = TRUE AND selling_price > 0
         ORDER BY margin ASC
         LIMIT 1`
      );
    })
    .then(({ rows: marginRows }) => {
      const lowMargin = marginRows[0];
      result.push(
        lowMargin
          ? {
              id: 'ins_03',
              type: 'rekomendasi',
              title: 'Rekomendasi Penyesuaian Harga',
              description: `${lowMargin.name} memiliki margin laba paling tipis (${Math.round(
                Number(lowMargin.margin) * 100
              )}%). Pertimbangkan meninjau harga jualnya.`,
              metric: `Margin ${Math.round(Number(lowMargin.margin) * 100)}%`,
            }
          : emptyRekomendasi
      );
      return result;
    });
};

const insights = async (req, res) => {
  try {
    const query = req.validatedQuery || req.query;
    const range = resolveMonth(query.month);

    // Ambil data transaksi bulan ini untuk dikirim ke DS API
    const { rows } = await db.query(
      `SELECT
         ti.transaction_id AS transactionId,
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
         AND t.created_at >= $1
         AND t.created_at < ($1::timestamp + INTERVAL '1 month')`,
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
    let insightsResult = null;
    let dsSource = false;

    if (dsUrl && dsKey) {
      try {
        const resp = await fetch(
          `${dsUrl}/api/predict?month=${range.month}&model=pola_hari`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-DS-Key': dsKey,
            },
            body: JSON.stringify({ data }),
          }
        );
        if (resp.ok) {
          const hasil = await resp.json();
          if (
            hasil.success &&
            hasil.data &&
            Array.isArray(hasil.data.prediksi) &&
            hasil.data.prediksi.length > 0
          ) {
            insightsResult = buildInsightsFromPrediksi(hasil.data);
            dsSource = true;
          }
        } else {
          console.error(
            `[analyticsController.insights] DS API responded ${resp.status}`
          );
        }
      } catch (err) {
        console.error('[analyticsController.insights] DS API error:', err.message);
      }
    }

    // Fallback ke hitungan internal jika DS tidak tersedia atau kosong
    if (!insightsResult) {
      insightsResult = await buildInsightsInternal(range);
    }

    return success(res, {
      generatedAt: new Date().toISOString(),
      source: dsSource ? 'data-science-api' : 'internal',
      insights: insightsResult,
    });
  } catch (error) {
    console.error('[analyticsController.insights]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

/**
 * Prediksi penjualan 7 hari ke depan via Data Science API (Vercel).
 * Backend ambil data transaksi dari PostgreSQL, kirim ke DS API, balas ke FE.
 * FE tidak pernah menyentuh DS API langsung.
 */
const prediksi = async (req, res) => {
  try {
    const query = req.validatedQuery || req.query;
    const range = resolveMonth(query.month);

    const { rows } = await db.query(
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
         AND t.created_at >= $1
         AND t.created_at < ($1::timestamp + INTERVAL '1 month')`,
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
