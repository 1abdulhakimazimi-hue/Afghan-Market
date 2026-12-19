-- Owner-managed public checkout configuration. Values are not payment secrets.
CREATE TABLE IF NOT EXISTS platform_settings (
  setting_key VARCHAR(80) PRIMARY KEY,
  setting_value JSONB NOT NULL,
  updated_by VARCHAR(254) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
