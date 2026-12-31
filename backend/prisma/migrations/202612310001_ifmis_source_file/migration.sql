-- The IFMIS file a voucher was read from; optional, existing vouchers are left empty
ALTER TABLE "transaction_approvals" ADD COLUMN IF NOT EXISTS "ifmisSourceFileUrl" TEXT;
