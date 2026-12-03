-- add-refunds task 1.7 - DB Part 4 v1.4 (owner 20/Nov/2026, point-sdd #40 comment 7028173688 item 1; RF-7):
-- a price-only refund of a product line stores quantity 0, so refund_items_amount_chk becomes
-- quantity >= 0 AND amount > 0. It only relaxes a check: no data changes and every old row stays valid.
-- Hand-written. Rollback = drop the check and add it back as quantity > 0 AND amount > 0.

ALTER TABLE refund_items DROP CONSTRAINT refund_items_amount_chk;

ALTER TABLE refund_items ADD CONSTRAINT refund_items_amount_chk CHECK (quantity >= 0 AND amount > 0);
