-- عضویت طلایی با اعتبار یک‌ساله
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS gold_until TIMESTAMPTZ;

-- اعضای طلایی قدیمی که تاریخ پایان ندارند، یک سال از زمان شروعشان اعتبار می‌گیرند.
UPDATE users
SET gold_until = COALESCE(gold_since, now()) + interval '1 year'
WHERE account_tier = 'gold' AND gold_until IS NULL;
