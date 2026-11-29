-- An Gia Smart Home 3D (CPM) — PostgreSQL Row Level Security (RLS) & Plan Seed
-- Run after `npx prisma migrate deploy` on Supabase / Railway PostgreSQL

-- 1. Enable & Force RLS on all multi-tenant tables
ALTER TABLE "Room" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Room" FORCE ROW LEVEL SECURITY;

ALTER TABLE "TenantProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TenantProfile" FORCE ROW LEVEL SECURITY;

ALTER TABLE "Invoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Invoice" FORCE ROW LEVEL SECURITY;

ALTER TABLE "UtilityReading" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UtilityReading" FORCE ROW LEVEL SECURITY;

ALTER TABLE "ContactLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ContactLog" FORCE ROW LEVEL SECURITY;

ALTER TABLE "Subscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Subscription" FORCE ROW LEVEL SECURITY;

-- 2. Strict Landlord Tenant Isolation Policies
-- The application sets `SET LOCAL app.tenant_id = '<tenant_uuid>'` inside every request transaction.
DROP POLICY IF EXISTS tenant_isolation_rooms ON "Room";
CREATE POLICY tenant_isolation_rooms ON "Room"
  FOR ALL
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

-- Allow public discovery of explicitly published vacant rooms only (never leaks private data)
DROP POLICY IF EXISTS public_published_rooms_select ON "Room";
CREATE POLICY public_published_rooms_select ON "Room"
  FOR SELECT
  USING ("isPublished" = true AND status = 'trong');

DROP POLICY IF EXISTS tenant_isolation_tenants ON "TenantProfile";
CREATE POLICY tenant_isolation_tenants ON "TenantProfile"
  FOR ALL
  USING (
    "landlordTenantId" = current_setting('app.tenant_id', true)
    OR "userId" = current_setting('app.user_id', true)
  )
  WITH CHECK ("landlordTenantId" = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS tenant_isolation_invoices ON "Invoice";
CREATE POLICY tenant_isolation_invoices ON "Invoice"
  FOR ALL
  USING (
    "tenantId" = current_setting('app.tenant_id', true)
    OR "tenantProfileId" IN (
      SELECT id FROM "TenantProfile" WHERE "userId" = current_setting('app.user_id', true)
    )
  )
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS tenant_isolation_readings ON "UtilityReading";
CREATE POLICY tenant_isolation_readings ON "UtilityReading"
  FOR ALL
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS tenant_isolation_contacts ON "ContactLog";
CREATE POLICY tenant_isolation_contacts ON "ContactLog"
  FOR ALL
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS tenant_isolation_subscriptions ON "Subscription";
CREATE POLICY tenant_isolation_subscriptions ON "Subscription"
  FOR ALL
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

-- 3. Seed updated Subscription Plans (Free 20 | Pro 100 | Business 1000 rooms)
INSERT INTO "SubscriptionPlan" (id, name, price, "maxRooms", "maxTenants", features, "trialDays")
VALUES
  (
    'plan-free',
    'free',
    0,
    20,
    50,
    ARRAY['manual_meter', 'invoices', '3d_basic', 'trial_30d'],
    30
  ),
  (
    'plan-pro',
    'pro',
    120000,
    100,
    -1,
    ARRAY['ocr', '3d_full', 'zalo_oa', 'search', 'analytics', 'priority_support'],
    30
  ),
  (
    'plan-business',
    'business',
    500000,
    1000,
    -1,
    ARRAY['ocr', 'ocr_batch', '3d_full', 'zalo_oa', 'search', 'analytics', 'priority_support', 'rls_backup'],
    30
  )
ON CONFLICT (name) DO UPDATE SET
  price = EXCLUDED.price,
  "maxRooms" = EXCLUDED."maxRooms",
  "maxTenants" = EXCLUDED."maxTenants",
  features = EXCLUDED.features,
  "trialDays" = EXCLUDED."trialDays";
