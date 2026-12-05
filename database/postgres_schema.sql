-- MYBARBER — Esquema PostgreSQL Normalizado Multi-Tenant (Producción)
-- Dominio de referencia: amrani09.ddns.net

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- 1. ROLES Y PERMISOS
CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(40) UNIQUE NOT NULL,
  name VARCHAR(80) NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  code VARCHAR(80) UNIQUE NOT NULL,
  module VARCHAR(40) NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INT REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INT REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- 2. USUARIOS Y AUTENTICACIÓN
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(190) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(40),
  avatar_url TEXT,
  role_slug VARCHAR(40) NOT NULL REFERENCES roles(slug),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified_at TIMESTAMPTZ,
  gdpr_consent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clients (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  loyalty_points INT NOT NULL DEFAULT 0,
  preferred_cut_notes TEXT,
  default_city VARCHAR(100),
  default_postal_code VARCHAR(20),
  marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE
);

-- 3. PLANES Y SUSCRIPCIONES (SAAS BILLING)
CREATE TABLE IF NOT EXISTS subscription_plans (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) UNIQUE NOT NULL, -- free, pro, business, enterprise
  name VARCHAR(80) NOT NULL,
  monthly_price_cents INT NOT NULL DEFAULT 0,
  vat_rate NUMERIC(5,2) NOT NULL DEFAULT 21.00,
  max_branches INT NOT NULL DEFAULT 1,
  max_professionals INT NOT NULL DEFAULT 2,
  storage_quota_mb INT NOT NULL DEFAULT 500,
  features_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  stripe_price_id VARCHAR(120),
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 4. BARBERÍAS (TENANTS) Y SUCURSALES
CREATE TABLE IF NOT EXISTS barbershops (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  owner_user_id UUID NOT NULL REFERENCES users(id),
  slug VARCHAR(120) UNIQUE NOT NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT,
  logo_url TEXT,
  cover_url TEXT,
  phone VARCHAR(40),
  email VARCHAR(190),
  website VARCHAR(255),
  instagram_handle VARCHAR(100),
  tax_id VARCHAR(40),
  stripe_account_id VARCHAR(120),
  stripe_onboarding_complete BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(30) NOT NULL DEFAULT 'active', -- active, suspended, pending_verification
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 0,
  rating_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  barbershop_id UUID NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  plan_id INT NOT NULL REFERENCES subscription_plans(id),
  status VARCHAR(30) NOT NULL DEFAULT 'active', -- trialing, active, past_due, canceled, suspended
  stripe_subscription_id VARCHAR(120),
  stripe_customer_id VARCHAR(120),
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_period_end TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  barbershop_id UUID NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  address_line VARCHAR(255) NOT NULL,
  city VARCHAR(100) NOT NULL,
  postal_code VARCHAR(20) NOT NULL,
  country VARCHAR(2) NOT NULL DEFAULT 'ES',
  latitude NUMERIC(9,6),
  longitude NUMERIC(9,6),
  phone VARCHAR(40),
  opening_hours_json JSONB NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 5. PROFESIONALES INDEPENDIENTES Y EMPLEADOS (IDENTIDAD PORTABLE)
CREATE TABLE IF NOT EXISTS professionals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug VARCHAR(120) UNIQUE NOT NULL,
  display_name VARCHAR(150) NOT NULL,
  bio TEXT,
  years_experience INT NOT NULL DEFAULT 1,
  specialties_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  languages_json JSONB NOT NULL DEFAULT '["Español"]'::jsonb,
  work_mode VARCHAR(30) NOT NULL DEFAULT 'shop', -- shop, home, hybrid
  is_independent BOOLEAN NOT NULL DEFAULT FALSE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verification_status VARCHAR(30) NOT NULL DEFAULT 'pending',
  home_service_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  home_base_city VARCHAR(100),
  home_base_lat NUMERIC(9,6),
  home_base_lng NUMERIC(9,6),
  max_radius_km INT NOT NULL DEFAULT 10,
  travel_fee_cents INT NOT NULL DEFAULT 0,
  min_advance_minutes INT NOT NULL DEFAULT 90,
  stripe_account_id VARCHAR(120),
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 0,
  rating_count INT NOT NULL DEFAULT 0,
  completed_services_count INT NOT NULL DEFAULT 0,
  badges_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  barbershop_id UUID NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  role_title VARCHAR(80) NOT NULL DEFAULT 'Barbero',
  can_accept_bookings BOOLEAN NOT NULL DEFAULT TRUE,
  can_publish_shop_gallery BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(20) NOT NULL DEFAULT 'active', -- active, inactive
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (branch_id, professional_id)
);

-- 6. ZONAS DE COBERTURA Y DIRECCIONES
CREATE TABLE IF NOT EXISTS coverage_zones (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  city VARCHAR(100) NOT NULL,
  postal_prefix VARCHAR(20),
  surcharge_cents INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS addresses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label VARCHAR(60) NOT NULL,
  street VARCHAR(255) NOT NULL,
  city VARCHAR(100) NOT NULL,
  postal_code VARCHAR(20) NOT NULL,
  latitude NUMERIC(9,6),
  longitude NUMERIC(9,6),
  notes TEXT
);

-- 7. SERVICIOS, CATEGORÍAS Y ASIENTOS
CREATE TABLE IF NOT EXISTS service_categories (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(60) UNIQUE NOT NULL,
  name VARCHAR(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  barbershop_id UUID REFERENCES barbershops(id) ON DELETE CASCADE,
  professional_id UUID REFERENCES professionals(id) ON DELETE CASCADE,
  category_id INT REFERENCES service_categories(id),
  name VARCHAR(140) NOT NULL,
  description TEXT,
  duration_minutes INT NOT NULL CHECK (duration_minutes >= 10),
  prep_buffer_minutes INT NOT NULL DEFAULT 5,
  cleanup_buffer_minutes INT NOT NULL DEFAULT 5,
  price_cents INT NOT NULL CHECK (price_cents >= 0),
  modality VARCHAR(20) NOT NULL DEFAULT 'shop', -- shop, home, both
  requires_deposit BOOLEAN NOT NULL DEFAULT FALSE,
  deposit_percent INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS seats (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  barbershop_id UUID NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(80) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' -- active, maintenance, inactive
);

CREATE TABLE IF NOT EXISTS seat_professionals (
  seat_id UUID REFERENCES seats(id) ON DELETE CASCADE,
  professional_id UUID REFERENCES professionals(id) ON DELETE CASCADE,
  PRIMARY KEY (seat_id, professional_id)
);

CREATE TABLE IF NOT EXISTS seat_services (
  seat_id UUID REFERENCES seats(id) ON DELETE CASCADE,
  service_id UUID REFERENCES services(id) ON DELETE CASCADE,
  PRIMARY KEY (seat_id, service_id)
);

-- 8. HORARIOS Y BLOQUEOS DE AGENDA
CREATE TABLE IF NOT EXISTS schedules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  break_start TIME,
  break_end TIME
);

CREATE TABLE IF NOT EXISTS schedule_blocks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  reason VARCHAR(40) NOT NULL, -- break, vacation, personal, travel
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  notes TEXT
);

-- 9. MOTOR DE RESERVAS Y LISTA DE ESPERA
CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  booking_code VARCHAR(24) UNIQUE NOT NULL,
  client_user_id UUID NOT NULL REFERENCES users(id),
  barbershop_id UUID REFERENCES barbershops(id),
  branch_id UUID REFERENCES branches(id),
  professional_id UUID NOT NULL REFERENCES professionals(id),
  seat_id UUID REFERENCES seats(id),
  service_id UUID NOT NULL REFERENCES services(id),
  modality VARCHAR(20) NOT NULL, -- shop, home
  source VARCHAR(30) NOT NULL DEFAULT 'marketplace', -- marketplace, shop_direct_agenda
  status VARCHAR(30) NOT NULL DEFAULT 'pending', -- pending, confirmed, in_progress, completed, canceled, no_show, refunded
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  lock_expires_at TIMESTAMPTZ,
  home_address TEXT,
  distance_km NUMERIC(6,2),
  estimated_travel_minutes INT DEFAULT 0,
  service_price_cents INT NOT NULL,
  travel_fee_cents INT NOT NULL DEFAULT 0,
  discount_cents INT NOT NULL DEFAULT 0,
  total_cents INT NOT NULL,
  payment_mode VARCHAR(30) NOT NULL, -- online_full, deposit, in_shop, home_prepaid
  payment_status VARCHAR(30) NOT NULL DEFAULT 'unpaid',
  client_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  EXCLUDE USING gist (
    professional_id WITH =,
    tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status IN ('pending', 'confirmed', 'in_progress'))
);

CREATE INDEX idx_bookings_tenant ON bookings(barbershop_id, starts_at);
CREATE INDEX idx_bookings_client ON bookings(client_user_id, starts_at DESC);

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  client_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  barbershop_id UUID REFERENCES barbershops(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  target_date DATE NOT NULL,
  preferred_window VARCHAR(40) NOT NULL DEFAULT 'any',
  status VARCHAR(20) NOT NULL DEFAULT 'waiting', -- waiting, notified, booked, expired
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. PAGOS, COMISIONES, REEMBOLSOS Y TRANSFERENCIAS
CREATE TABLE IF NOT EXISTS commissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  scope VARCHAR(30) NOT NULL, -- global, barbershop, professional, service
  target_id UUID,
  new_client_percent NUMERIC(5,2) NOT NULL DEFAULT 12.00,
  recurring_client_percent NUMERIC(5,2) NOT NULL DEFAULT 5.00,
  direct_agenda_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  subscription_id UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
  idempotency_key VARCHAR(120) UNIQUE NOT NULL,
  provider VARCHAR(30) NOT NULL DEFAULT 'stripe',
  provider_intent_id VARCHAR(140),
  amount_cents INT NOT NULL,
  platform_fee_cents INT NOT NULL DEFAULT 0,
  seller_net_cents INT NOT NULL DEFAULT 0,
  currency VARCHAR(3) NOT NULL DEFAULT 'EUR',
  status VARCHAR(30) NOT NULL, -- requires_payment, succeeded, refunded, failed
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  payment_id UUID NOT NULL REFERENCES payments(id),
  amount_cents INT NOT NULL,
  reason TEXT NOT NULL,
  processed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transfers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  payment_id UUID NOT NULL REFERENCES payments(id),
  destination_account VARCHAR(140) NOT NULL,
  amount_cents INT NOT NULL,
  status VARCHAR(30) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  barbershop_id UUID NOT NULL REFERENCES barbershops(id),
  invoice_number VARCHAR(50) UNIQUE NOT NULL,
  subtotal_cents INT NOT NULL,
  vat_cents INT NOT NULL,
  total_cents INT NOT NULL,
  status VARCHAR(20) NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. VALORACIONES, FAVORITOS Y FIDELIZACIÓN
CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  booking_id UUID UNIQUE NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  client_user_id UUID NOT NULL REFERENCES users(id),
  professional_id UUID NOT NULL REFERENCES professionals(id),
  barbershop_id UUID REFERENCES barbershops(id),
  overall_rating SMALLINT NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  quality_rating SMALLINT NOT NULL CHECK (quality_rating BETWEEN 1 AND 5),
  punctuality_rating SMALLINT NOT NULL CHECK (punctuality_rating BETWEEN 1 AND 5),
  value_rating SMALLINT NOT NULL CHECK (value_rating BETWEEN 1 AND 5),
  hygiene_rating SMALLINT NOT NULL CHECK (hygiene_rating BETWEEN 1 AND 5),
  home_comfort_rating SMALLINT,
  comment TEXT,
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  moderation_status VARCHAR(20) NOT NULL DEFAULT 'approved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS favorites (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  client_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type VARCHAR(20) NOT NULL, -- barbershop, professional
  target_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (client_user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS promotions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  barbershop_id UUID REFERENCES barbershops(id) ON DELETE CASCADE,
  professional_id UUID REFERENCES professionals(id) ON DELETE CASCADE,
  title VARCHAR(140) NOT NULL,
  description TEXT,
  discount_percent INT NOT NULL CHECK (discount_percent BETWEEN 1 AND 90),
  coupon_code VARCHAR(40) UNIQUE NOT NULL,
  is_last_minute BOOLEAN NOT NULL DEFAULT FALSE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 12. PORTFOLIO, ARCHIVOS MULTIMEDIA Y MODERACIÓN
CREATE TABLE IF NOT EXISTS portfolio_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  barbershop_id UUID REFERENCES barbershops(id) ON DELETE SET NULL,
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  media_type VARCHAR(15) NOT NULL, -- image, video
  category VARCHAR(60) NOT NULL, -- degradados, barba, clasico, moderno, transformacion
  title VARCHAR(150) NOT NULL,
  description TEXT,
  media_url TEXT NOT NULL,
  thumbnail_url TEXT,
  mime_type VARCHAR(80) NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  client_consent_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL DEFAULT 0,
  views_count INT NOT NULL DEFAULT 0,
  likes_count INT NOT NULL DEFAULT 0,
  moderation_status VARCHAR(20) NOT NULL DEFAULT 'approved', -- approved, under_review, hidden
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS media_reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  target_type VARCHAR(20) NOT NULL, -- portfolio, review
  target_id UUID NOT NULL,
  reporter_user_id UUID REFERENCES users(id),
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open', -- open, resolved, dismissed
  resolved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. NOTIFICACIONES, SMTP, AUDITORÍA Y SOPORTE
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel VARCHAR(20) NOT NULL, -- in_app, email, push
  event_type VARCHAR(60) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS smtp_settings (
  id SERIAL PRIMARY KEY,
  host VARCHAR(190),
  port INT DEFAULT 587,
  username VARCHAR(190),
  encrypted_password TEXT,
  encryption VARCHAR(15) DEFAULT 'tls',
  from_address VARCHAR(190),
  from_name VARCHAR(120) DEFAULT 'MYBARBER',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_user_id UUID REFERENCES users(id),
  delegated_target_user_id UUID REFERENCES users(id),
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(100),
  reason TEXT,
  metadata_json JSONB DEFAULT '{}'::jsonb,
  ip_address INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id),
  subject VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  priority VARCHAR(20) NOT NULL DEFAULT 'normal',
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
