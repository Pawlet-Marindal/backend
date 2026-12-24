/**
 * Data transaksi SINTETIS untuk uji chatbot BI (bukan data asli Marindal).
 * Jalankan setelah `npm run seed`:  node database/seed-transactions.js
 * Hapus lagi:  DELETE FROM transactions WHERE notes = 'SINTETIS';
 */
require('dotenv').config();
const db = require('../src/config/database');

const TOTAL = 500;       // jumlah transaksi
const DAYS = 180;        // sebar ke 6 bulan terakhir
const PAYMENTS = ['Tunai', 'QRIS', 'Transfer'];
const rnd = (n) => Math.floor(Math.random() * n);
const fmt = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

(async () => {
  const { rows: countRows } = await db.query("SELECT COUNT(*) AS n FROM transactions WHERE notes = 'SINTETIS'");
  const n = countRows[0].n;
  if (Number(n) > 0) { console.log('Data sintetis sudah ada, dibatalkan.'); return db.end(); }

  const { rows: products } = await db.query('SELECT id, name, cost_price, selling_price FROM products WHERE is_active = TRUE');
  const { rows: users } = await db.query('SELECT id FROM users WHERE is_active = TRUE');
  if (!products.length || !users.length) { console.log('Jalankan "npm run seed" dulu.'); return db.end(); }

  const { rows: maxRows } = await db.query(
    "SELECT COALESCE(MAX(SUBSTRING(transaction_code FROM 5)::BIGINT), 0) AS m FROM transactions WHERE transaction_code LIKE 'TRX-%'"
  );
  const m = Number(maxRows[0].m);

  for (let i = 1; i <= TOTAL; i++) {
    const created = fmt(new Date(Date.now() - rnd(DAYS * 86400000)));
    const picked = [...products].sort(() => Math.random() - 0.5).slice(0, 1 + rnd(3));
    const items = picked.map((p) => {
      const qty = 1 + rnd(3), cost = Number(p.cost_price), sell = Number(p.selling_price);
      return [p.id, p.name, cost, sell, qty, cost * qty, sell * qty, (sell - cost) * qty];
    });
    const sum = (idx) => items.reduce((a, it) => a + it[idx], 0);
    const voided = Math.random() < 0.05;

    const { rows: inserted } = await db.query(
      `INSERT INTO transactions
        (transaction_code, employee_id, total_cost, total_sales, total_profit, payment_method, notes, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'SINTETIS', $7, $8) RETURNING id`,
      [`TRX-${String(m + i).padStart(4, '0')}`, users[rnd(users.length)].id,
       sum(5), sum(6), sum(7), PAYMENTS[rnd(PAYMENTS.length)], voided ? 'voided' : 'active', created]
    );

    for (const it of items) {
      await db.query(
        `INSERT INTO transaction_items
          (transaction_id, product_id, product_name_snapshot, cost_price_snapshot, selling_price_snapshot,
           quantity, subtotal_cost, subtotal_sales, subtotal_profit)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [inserted[0].id, ...it]
      );
    }
  }

  console.log(`Selesai: ${TOTAL} transaksi sintetis dibuat.`);
  await db.end();
})().catch((e) => { console.error('Gagal:', e.message); process.exit(1); });
