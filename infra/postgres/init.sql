-- An Gia Smart Home 3D (CPM) — Multi-Tenant PostgreSQL Schema, RLS Policies & Real-Time CDC Backup Triggers
-- Optimized with composite indexes for Business tier (up to 1,000 rooms per landlord tenant)

CREATE TABLE IF NOT EXISTS buildings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-acc-landlord-01',
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  floors INTEGER NOT NULL DEFAULT 4,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-acc-landlord-01',
  building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
  floor INTEGER NOT NULL,
  room_number TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('phong_tro', 'van_phong', 'kho', 'chung_cu')),
  area DOUBLE PRECISION NOT NULL,
  monthly_rent BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('trong', 'da_thue', 'bao_tri', 'dat_coc')),
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  pin_x DOUBLE PRECISION NOT NULL DEFAULT 0,
  pin_y DOUBLE PRECISION NOT NULL DEFAULT 0,
  pin_z DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, room_number)
);

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-acc-landlord-01',
  room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  cccd TEXT,
  status TEXT NOT NULL CHECK (status IN ('dang_thue', 'da_chuyen_di', 'dat_coc')),
  move_in_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-acc-landlord-01',
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  tenant_profile_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  period CHAR(7) NOT NULL,
  electricity_kwh INTEGER NOT NULL DEFAULT 0,
  water_m3 INTEGER NOT NULL DEFAULT 0,
  total_amount BIGINT NOT NULL,
  paid_amount BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('chua_thanh_toan', 'da_thanh_toan', 'qua_han')),
  due_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS maintenance_tickets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-acc-landlord-01',
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('thap', 'trung_binh', 'cao', 'khan_cap')),
  status TEXT NOT NULL CHECK (status IN ('moi', 'dang_xu_ly', 'hoan_thanh', 'dong')),
  assigned_to TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS backup_audit_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'system',
  trigger_source TEXT NOT NULL,
  wal_lsn TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('verified', 'archived', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Composite Multi-Tenant Indexes optimized for 1,000-room pagination & filtering
CREATE INDEX IF NOT EXISTS idx_buildings_tenant ON buildings(tenant_id);
CREATE INDEX IF NOT EXISTS idx_rooms_tenant_floor_status ON rooms(tenant_id, floor, status);
CREATE INDEX IF NOT EXISTS idx_rooms_published_vacant ON rooms(is_published, status) WHERE is_published = TRUE;
CREATE INDEX IF NOT EXISTS idx_tenants_tenant_status ON tenants(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant_period_status ON invoices(tenant_id, period, status);
CREATE INDEX IF NOT EXISTS idx_invoices_room_period ON invoices(room_id, period);
CREATE INDEX IF NOT EXISTS idx_tickets_tenant_status ON maintenance_tickets(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_backup_audit_created ON backup_audit_log(created_at DESC);

-- Real-Time Change Data Capture (CDC) trigger notifying the backup daemon immediately on writes
CREATE OR REPLACE FUNCTION cpm_notify_realtime_change()
RETURNS TRIGGER AS $$
DECLARE
  row_id TEXT;
BEGIN
  row_id := COALESCE(NEW.id, OLD.id);
  PERFORM pg_notify(
    'cpm_realtime_changes',
    json_build_object(
      'table', TG_TABLE_NAME,
      'op', TG_OP,
      'id', row_id,
      'wal_lsn', pg_current_wal_lsn()::text,
      'ts', NOW()
    )::text
  );
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rooms_realtime_backup ON rooms;
CREATE TRIGGER trg_rooms_realtime_backup
  AFTER INSERT OR UPDATE OR DELETE ON rooms
  FOR EACH ROW EXECUTE FUNCTION cpm_notify_realtime_change();

DROP TRIGGER IF EXISTS trg_tenants_realtime_backup ON tenants;
CREATE TRIGGER trg_tenants_realtime_backup
  AFTER INSERT OR UPDATE OR DELETE ON tenants
  FOR EACH ROW EXECUTE FUNCTION cpm_notify_realtime_change();

DROP TRIGGER IF EXISTS trg_invoices_realtime_backup ON invoices;
CREATE TRIGGER trg_invoices_realtime_backup
  AFTER INSERT OR UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION cpm_notify_realtime_change();

DROP TRIGGER IF EXISTS trg_tickets_realtime_backup ON maintenance_tickets;
CREATE TRIGGER trg_tickets_realtime_backup
  AFTER INSERT OR UPDATE OR DELETE ON maintenance_tickets
  FOR EACH ROW EXECUTE FUNCTION cpm_notify_realtime_change();

-- Multi-role Subscription Billing (Free: 20 rooms | Pro: 100 rooms | Business: 1,000 rooms)
CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY CHECK (id IN ('free', 'pro', 'business')),
  name TEXT NOT NULL,
  price_monthly BIGINT NOT NULL DEFAULT 0,
  max_rooms INTEGER NOT NULL,
  max_tenants INTEGER NOT NULL,
  trial_days INTEGER NOT NULL DEFAULT 30,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO subscription_plans (id, name, price_monthly, max_rooms, max_tenants, trial_days)
VALUES
  ('free', 'Free', 0, 20, 50, 30),
  ('pro', 'Pro', 120000, 100, -1, 30),
  ('business', 'Business', 500000, 1000, -1, 30)
ON CONFLICT (id) DO UPDATE SET
  price_monthly = EXCLUDED.price_monthly,
  max_rooms = EXCLUDED.max_rooms,
  max_tenants = EXCLUDED.max_tenants,
  trial_days = EXCLUDED.trial_days;

CREATE TABLE IF NOT EXISTS landlord_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE,
  landlord_id TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  status TEXT NOT NULL CHECK (status IN ('trial', 'active', 'expired', 'cancelled')),
  trial_start_date TIMESTAMPTZ NOT NULL,
  trial_end_date TIMESTAMPTZ NOT NULL,
  next_billing_date TIMESTAMPTZ,
  payment_method TEXT CHECK (payment_method IN ('momo', 'zalopay', 'bank_transfer', 'card')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-acc-landlord-01',
  user_id TEXT NOT NULL,
  invoice_id TEXT REFERENCES invoices(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN ('rent_payment', 'subscription_payment', 'utility_payment')),
  amount BIGINT NOT NULL CHECK (amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'VND',
  method TEXT NOT NULL CHECK (method IN ('momo', 'zalopay', 'bank_transfer', 'card')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed', 'refunded')),
  reference_id TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

DROP TRIGGER IF EXISTS trg_payments_realtime_backup ON payment_transactions;
CREATE TRIGGER trg_payments_realtime_backup
  AFTER INSERT OR UPDATE ON payment_transactions
  FOR EACH ROW EXECUTE FUNCTION cpm_notify_realtime_change();

-- Immutable Multi-Role Users (OAuth Google/Facebook for Tenant, Email/Password for Landlord)
CREATE TABLE IF NOT EXISTS app_users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  email TEXT UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL CHECK (role IN ('tenant', 'landlord')),
  full_name TEXT NOT NULL,
  phone TEXT,
  avatar_url TEXT,
  provider TEXT NOT NULL CHECK (provider IN ('email', 'facebook', 'google')),
  provider_id TEXT NOT NULL,
  cccd_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Utility Meter Readings (Free: manual, Pro/Business: OCR verified)
CREATE TABLE IF NOT EXISTS utility_readings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-acc-landlord-01',
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  period CHAR(7) NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('electricity', 'water')),
  previous_reading INTEGER NOT NULL,
  current_reading INTEGER NOT NULL CHECK (current_reading >= previous_reading),
  reading_method TEXT NOT NULL CHECK (reading_method IN ('manual', 'ocr')),
  ocr_image_url TEXT,
  ocr_raw_text TEXT,
  ocr_confidence DOUBLE PRECISION,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Direct External Contact Tracking (Zalo / Facebook Messenger / Phone — no message content stored)
CREATE TABLE IF NOT EXISTS contact_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-acc-landlord-01',
  tenant_profile_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  landlord_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('zalo', 'facebook_messenger', 'phone_call')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_readings_realtime_backup ON utility_readings;
CREATE TRIGGER trg_readings_realtime_backup
  AFTER INSERT OR UPDATE ON utility_readings
  FOR EACH ROW EXECUTE FUNCTION cpm_notify_realtime_change();

DROP TRIGGER IF EXISTS trg_contacts_realtime_backup ON contact_logs;
CREATE TRIGGER trg_contacts_realtime_backup
  AFTER INSERT ON contact_logs
  FOR EACH ROW EXECUTE FUNCTION cpm_notify_realtime_change();

-- === POSTGRESQL ROW LEVEL SECURITY (Multi-tenant Isolation) ===
ALTER TABLE buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE landlord_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE utility_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_buildings_tenant ON buildings;
CREATE POLICY rls_buildings_tenant ON buildings
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS rls_rooms_tenant ON rooms;
CREATE POLICY rls_rooms_tenant ON rooms
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS rls_rooms_public_vacant ON rooms;
CREATE POLICY rls_rooms_public_vacant ON rooms
  FOR SELECT USING (is_published = TRUE AND status = 'trong');

DROP POLICY IF EXISTS rls_tenants_isolation ON tenants;
CREATE POLICY rls_tenants_isolation ON tenants
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS rls_invoices_isolation ON invoices;
CREATE POLICY rls_invoices_isolation ON invoices
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS rls_tickets_isolation ON maintenance_tickets;
CREATE POLICY rls_tickets_isolation ON maintenance_tickets
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS rls_subscriptions_isolation ON landlord_subscriptions;
CREATE POLICY rls_subscriptions_isolation ON landlord_subscriptions
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS rls_payments_isolation ON payment_transactions;
CREATE POLICY rls_payments_isolation ON payment_transactions
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS rls_readings_isolation ON utility_readings;
CREATE POLICY rls_readings_isolation ON utility_readings
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS rls_contacts_isolation ON contact_logs;
CREATE POLICY rls_contacts_isolation ON contact_logs
  FOR ALL USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
