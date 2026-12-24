-- Store the trusted SHA-256 digest of every APK before the Android client may install it.
ALTER TABLE apps
  ADD COLUMN IF NOT EXISTS apk_sha256 CHAR(64);

ALTER TABLE apps
  ADD CONSTRAINT apps_apk_sha256_format_check
  CHECK (apk_sha256 IS NULL OR apk_sha256 ~ '^[0-9a-f]{64}$');
