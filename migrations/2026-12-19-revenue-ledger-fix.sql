-- Safe follow-up for Afghan Market revenue ledger.
-- A sale and a later refund must be allowed to reference the same order,
-- while duplicate sale entries for one order remain impossible.
ALTER TABLE platform_revenue_ledger
  DROP CONSTRAINT IF EXISTS platform_revenue_ledger_order_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS platform_revenue_ledger_one_sale_per_order
  ON platform_revenue_ledger(order_id) WHERE entry_type='sale';

CREATE INDEX IF NOT EXISTS payment_records_pending_created_idx
  ON payment_records(status, created_at ASC);

-- Only one unverified payment attempt may be open for an order at a time.
CREATE UNIQUE INDEX IF NOT EXISTS payment_records_one_open_payment_per_order
  ON payment_records(order_id) WHERE status IN ('pending','verified');
