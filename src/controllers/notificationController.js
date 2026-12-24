const db = require('../config/database');
const { success, fail } = require('../utils/response');

const mapNotification = (row) => ({
  id: String(row.id),
  type: row.type,
  title: row.title,
  message: row.message,
  read: Boolean(row.is_read),
  createdAt: new Date(row.created_at).toISOString(),
});

// Notifikasi milik user yang login, terbaru di atas (default 50, maksimal 100).
const list = async (req, res) => {
  try {
    const query = req.validatedQuery || req.query;
    const limit = Number(query.limit) || 50;
    const { rows } = await db.query(
      `SELECT id, type, title, message, is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT ${limit}`,
      [req.user.id]
    );

    return success(res, rows.map(mapNotification));
  } catch (error) {
    console.error('[notificationController.list]', error);
    return fail(res, 500, 'Terjadi kesalahan pada server. Silakan coba lagi.');
  }
};

const markAllRead = async (req, res) => {
  try {
    await db.query(
      'UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE user_id = $1 AND is_read = FALSE',
      [req.user.id]
    );
    return success(res, { updated: true });
  } catch (error) {
    console.error('[notificationController.markAllRead]', error);
    return fail(res, 500, 'Gagal memperbarui notifikasi. Silakan coba lagi.');
  }
};

const markRead = async (req, res) => {
  try {
    const { id } = req.validatedParams || req.params;
    const result = await db.query(
      'UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE id = $1 AND user_id = $2',
      [id, req.user.id]
    );

    if (!result.rowCount) {
      return fail(res, 404, 'Notifikasi tidak ditemukan.');
    }

    return success(res, { updated: true });
  } catch (error) {
    console.error('[notificationController.markRead]', error);
    return fail(res, 500, 'Gagal memperbarui notifikasi. Silakan coba lagi.');
  }
};

module.exports = { list, markAllRead, markRead };
