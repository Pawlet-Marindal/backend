-- Tambah kolom avatar_url pada tabel users untuk menyimpan tautan/data URL foto profil.
-- Portable MySQL/MariaDB: cek information_schema sebelum ALTER.

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'avatar_url'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE users ADD COLUMN avatar_url MEDIUMTEXT NULL AFTER role',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
