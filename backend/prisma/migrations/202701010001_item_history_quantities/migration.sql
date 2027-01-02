-- How many units a history entry moved, and how many the record holds after it; optional, older entries are left empty
ALTER TABLE "item_history" ADD COLUMN IF NOT EXISTS "quantity" DOUBLE PRECISION;
ALTER TABLE "item_history" ADD COLUMN IF NOT EXISTS "balanceAfter" DOUBLE PRECISION;
