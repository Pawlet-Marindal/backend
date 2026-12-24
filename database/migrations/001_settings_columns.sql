-- Kolom pengaturan toko yang dipakai frontend.
ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS whatsapp VARCHAR(30),
  ADD COLUMN IF NOT EXISTS footer_struk TEXT,
  ADD COLUMN IF NOT EXISTS jam_operasional VARCHAR(100);
