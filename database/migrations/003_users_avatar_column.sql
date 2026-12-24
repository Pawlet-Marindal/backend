-- Avatar user dapat berisi URL atau data URL.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL;
