import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';
import { CURRENT_PRIVACY_VERSION, DATA_DIR, hashPassword } from './config.ts';

export const DB_PATH = path.join(DATA_DIR, 'mybarber.db');
export let db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
`);

export function reopenDatabase(): void {
  try {
    db.close();
  } catch {
    // Already closed
  }
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
  `);
  initDatabase();
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      avatar_url TEXT,
      role TEXT NOT NULL, -- superadmin, barbershop_admin, barber, independent_pro, client
      is_active INTEGER NOT NULL DEFAULT 1,
      approval_status TEXT NOT NULL DEFAULT 'approved', -- approved, pending, rejected
      loyalty_points INTEGER NOT NULL DEFAULT 0,
      preferred_cut_notes TEXT DEFAULT '',
      default_city TEXT DEFAULT 'Madrid',
      gdpr_consent_at TEXT,
      terms_accepted_at TEXT,
      privacy_policy_version TEXT DEFAULT '',
      marketing_consent INTEGER NOT NULL DEFAULT 0,
      marketing_consent_at TEXT,
      gdpr_consent_ip TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      monthly_price_cents INTEGER NOT NULL,
      vat_rate REAL NOT NULL DEFAULT 21.0,
      max_branches INTEGER NOT NULL,
      max_professionals INTEGER NOT NULL,
      storage_quota_mb INTEGER NOT NULL,
      features_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS barbershops (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id),
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      logo_url TEXT,
      cover_url TEXT,
      phone TEXT,
      email TEXT,
      instagram TEXT,
      plan_code TEXT NOT NULL DEFAULT 'pro',
      subscription_status TEXT NOT NULL DEFAULT 'active',
      stripe_account_id TEXT,
      stripe_connected INTEGER NOT NULL DEFAULT 0,
      accepted_payment_methods_json TEXT NOT NULL DEFAULT '["cash","card","bizum"]',
      approval_status TEXT NOT NULL DEFAULT 'approved', -- approved, pending, rejected
      status TEXT NOT NULL DEFAULT 'active', -- active, suspended
      rating_avg REAL NOT NULL DEFAULT 0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      barbershop_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      address_line TEXT NOT NULL,
      city TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      phone TEXT,
      opening_hours_json TEXT NOT NULL,
      is_primary INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS professionals (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      bio TEXT NOT NULL,
      years_experience INTEGER NOT NULL DEFAULT 3,
      specialties_json TEXT NOT NULL,
      languages_json TEXT NOT NULL,
      work_mode TEXT NOT NULL DEFAULT 'shop', -- shop, home, hybrid
      is_independent INTEGER NOT NULL DEFAULT 0,
      is_verified INTEGER NOT NULL DEFAULT 1,
      home_service_enabled INTEGER NOT NULL DEFAULT 0,
      home_base_city TEXT NOT NULL DEFAULT 'Madrid',
      home_base_lat REAL NOT NULL DEFAULT 40.4168,
      home_base_lng REAL NOT NULL DEFAULT -3.7038,
      max_radius_km INTEGER NOT NULL DEFAULT 12,
      travel_fee_cents INTEGER NOT NULL DEFAULT 800,
      min_advance_minutes INTEGER NOT NULL DEFAULT 60,
      coverage_zones_json TEXT NOT NULL DEFAULT '[]',
      stripe_connected INTEGER NOT NULL DEFAULT 0,
      accepted_payment_methods_json TEXT NOT NULL DEFAULT '["cash","card","bizum"]',
      approval_status TEXT NOT NULL DEFAULT 'approved', -- approved, pending, rejected
      rating_avg REAL NOT NULL DEFAULT 0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      completed_services_count INTEGER NOT NULL DEFAULT 0,
      badges_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employees (
      id TEXT PRIMARY KEY,
      barbershop_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
      role_title TEXT NOT NULL DEFAULT 'Master Barber',
      can_accept_bookings INTEGER NOT NULL DEFAULT 1,
      can_publish_shop_gallery INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      UNIQUE (branch_id, professional_id)
    );

    CREATE TABLE IF NOT EXISTS services (
      id TEXT PRIMARY KEY,
      barbershop_id TEXT REFERENCES barbershops(id) ON DELETE CASCADE,
      professional_id TEXT REFERENCES professionals(id) ON DELETE CASCADE,
      category TEXT NOT NULL, -- Degradados, Barba, Corte Clásico, Corte Moderno, Transformación
      name TEXT NOT NULL,
      description TEXT,
      duration_minutes INTEGER NOT NULL,
      prep_buffer_minutes INTEGER NOT NULL DEFAULT 5,
      cleanup_buffer_minutes INTEGER NOT NULL DEFAULT 5,
      price_cents INTEGER NOT NULL,
      modality TEXT NOT NULL DEFAULT 'shop', -- shop, home, both
      requires_deposit INTEGER NOT NULL DEFAULT 0,
      deposit_percent INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS seats (
      id TEXT PRIMARY KEY,
      barbershop_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active', -- active, maintenance, inactive
      allowed_professional_ids_json TEXT NOT NULL DEFAULT '[]',
      allowed_service_ids_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY,
      professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
      branch_id TEXT REFERENCES branches(id) ON DELETE CASCADE,
      weekday INTEGER NOT NULL, -- 0=Dom .. 6=Sab
      start_time TEXT NOT NULL, -- HH:MM
      end_time TEXT NOT NULL,
      break_start TEXT,
      break_end TEXT
    );

    CREATE TABLE IF NOT EXISTS schedule_blocks (
      id TEXT PRIMARY KEY,
      professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      booking_code TEXT UNIQUE NOT NULL,
      client_user_id TEXT NOT NULL REFERENCES users(id),
      barbershop_id TEXT REFERENCES barbershops(id),
      branch_id TEXT REFERENCES branches(id),
      professional_id TEXT NOT NULL REFERENCES professionals(id),
      seat_id TEXT REFERENCES seats(id),
      service_id TEXT NOT NULL REFERENCES services(id),
      modality TEXT NOT NULL, -- shop, home
      source TEXT NOT NULL DEFAULT 'marketplace', -- marketplace, shop_direct_agenda
      status TEXT NOT NULL DEFAULT 'confirmed', -- pending, confirmed, in_progress, completed, canceled, no_show, refunded
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      lock_expires_at TEXT,
      home_address TEXT,
      distance_km REAL DEFAULT 0,
      estimated_travel_minutes INTEGER DEFAULT 0,
      service_price_cents INTEGER NOT NULL,
      travel_fee_cents INTEGER NOT NULL DEFAULT 0,
      discount_cents INTEGER NOT NULL DEFAULT 0,
      total_cents INTEGER NOT NULL,
      commission_percent REAL NOT NULL DEFAULT 0,
      platform_fee_cents INTEGER NOT NULL DEFAULT 0,
      seller_net_cents INTEGER NOT NULL DEFAULT 0,
      payment_mode TEXT NOT NULL, -- in_shop (legacy: online_full, deposit, home_prepaid)
      payment_method TEXT DEFAULT 'cash', -- cash, card, bizum
      payment_status TEXT NOT NULL DEFAULT 'unpaid', -- unpaid, deposit_paid, paid, refunded
      coupon_code TEXT,
      client_notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS waitlist_entries (
      id TEXT PRIMARY KEY,
      client_user_id TEXT NOT NULL REFERENCES users(id),
      barbershop_id TEXT REFERENCES barbershops(id),
      professional_id TEXT NOT NULL REFERENCES professionals(id),
      service_id TEXT NOT NULL REFERENCES services(id),
      target_date TEXT NOT NULL,
      preferred_window TEXT NOT NULL DEFAULT 'any',
      status TEXT NOT NULL DEFAULT 'waiting',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS portfolio_items (
      id TEXT PRIMARY KEY,
      professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
      barbershop_id TEXT REFERENCES barbershops(id) ON DELETE SET NULL,
      service_id TEXT REFERENCES services(id) ON DELETE SET NULL,
      media_type TEXT NOT NULL DEFAULT 'image', -- image, video
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      media_url TEXT NOT NULL,
      thumbnail_url TEXT,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      client_consent_confirmed INTEGER NOT NULL DEFAULT 1,
      is_featured INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      views_count INTEGER NOT NULL DEFAULT 0,
      likes_count INTEGER NOT NULL DEFAULT 0,
      moderation_status TEXT NOT NULL DEFAULT 'approved', -- approved, under_review, hidden
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      booking_id TEXT UNIQUE NOT NULL REFERENCES bookings(id),
      client_user_id TEXT NOT NULL REFERENCES users(id),
      professional_id TEXT NOT NULL REFERENCES professionals(id),
      barbershop_id TEXT REFERENCES barbershops(id),
      overall_rating INTEGER NOT NULL,
      quality_rating INTEGER NOT NULL,
      punctuality_rating INTEGER NOT NULL,
      value_rating INTEGER NOT NULL,
      hygiene_rating INTEGER NOT NULL,
      home_comfort_rating INTEGER,
      comment TEXT NOT NULL,
      moderation_status TEXT NOT NULL DEFAULT 'approved',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favorites (
      id TEXT PRIMARY KEY,
      client_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL, -- barbershop, professional
      target_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (client_user_id, target_type, target_id)
    );

    CREATE TABLE IF NOT EXISTS promotions (
      id TEXT PRIMARY KEY,
      barbershop_id TEXT REFERENCES barbershops(id) ON DELETE CASCADE,
      professional_id TEXT REFERENCES professionals(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT,
      discount_percent INTEGER NOT NULL,
      coupon_code TEXT UNIQUE NOT NULL,
      is_last_minute INTEGER NOT NULL DEFAULT 0,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS commission_rules (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL, -- global, home_service, barbershop, professional
      target_id TEXT,
      label TEXT NOT NULL,
      new_client_percent REAL NOT NULL,
      recurring_client_percent REAL NOT NULL,
      direct_agenda_percent REAL NOT NULL DEFAULT 0.0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      booking_id TEXT REFERENCES bookings(id),
      barbershop_id TEXT REFERENCES barbershops(id),
      type TEXT NOT NULL, -- booking, subscription
      idempotency_key TEXT UNIQUE NOT NULL,
      provider TEXT NOT NULL DEFAULT 'stripe',
      provider_intent_id TEXT,
      amount_cents INTEGER NOT NULL,
      platform_fee_cents INTEGER NOT NULL,
      seller_net_cents INTEGER NOT NULL,
      status TEXT NOT NULL, -- succeeded, refunded, pending
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_reports (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL, -- portfolio, review
      target_id TEXT NOT NULL,
      reporter_user_id TEXT REFERENCES users(id),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open', -- open, resolved, dismissed
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel TEXT NOT NULL DEFAULT 'in_app',
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS smtp_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      host TEXT DEFAULT '',
      port INTEGER DEFAULT 587,
      username TEXT DEFAULT '',
      encrypted_password TEXT DEFAULT '',
      encryption TEXT DEFAULT 'tls',
      from_address TEXT DEFAULT 'no-reply@mybarber.es',
      from_name TEXT DEFAULT 'MYBARBER',
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      delegated_target_user_id TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      reason TEXT,
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_templates (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_threads (
      id TEXT PRIMARY KEY,
      participant_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      participant_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      context_type TEXT NOT NULL DEFAULT 'direct',
      barbershop_id TEXT REFERENCES barbershops(id) ON DELETE SET NULL,
      professional_id TEXT REFERENCES professionals(id) ON DELETE SET NULL,
      booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL,
      context_label TEXT DEFAULT '',
      last_message_preview TEXT DEFAULT '',
      last_message_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (participant_a_id, participant_b_id)
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
      sender_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_msg_id TEXT,
      body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      read_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_client_msg
      ON chat_messages(thread_id, sender_user_id, client_msg_id)
      WHERE client_msg_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_chat_messages_thread
      ON chat_messages(thread_id, created_at);

    CREATE TABLE IF NOT EXISTS user_mfa (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0,
      secret_encrypted TEXT NOT NULL,
      recovery_codes_json TEXT NOT NULL DEFAULT '[]',
      verified_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_registrations (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      role TEXT NOT NULL,
      shop_name TEXT DEFAULT '',
      city TEXT DEFAULT 'Madrid',
      address_line TEXT DEFAULT '',
      postal_code TEXT DEFAULT '28001',
      specialties_json TEXT DEFAULT '["Degradados","Barba"]',
      secret_encrypted TEXT NOT NULL DEFAULT '',
      email_code_hash TEXT NOT NULL DEFAULT '',
      email_code_attempts INTEGER NOT NULL DEFAULT 0,
      invite_token TEXT DEFAULT '',
      gdpr_accepted INTEGER NOT NULL DEFAULT 0,
      marketing_consent INTEGER NOT NULL DEFAULT 0,
      privacy_version TEXT NOT NULL DEFAULT '2026-12-v1',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_verification_codes (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_email_codes_lookup
      ON email_verification_codes(email, purpose, consumed_at);

    CREATE TABLE IF NOT EXISTS platform_invitations (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('client', 'barbershop_admin', 'independent_pro')),
      invited_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      custom_message TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
      email_sent INTEGER NOT NULL DEFAULT 0,
      email_error TEXT DEFAULT '',
      expires_at TEXT NOT NULL,
      accepted_at TEXT,
      accepted_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_platform_invitations_email ON platform_invitations(email);

    CREATE TABLE IF NOT EXISTS barbershop_bonuses (
      id TEXT PRIMARY KEY,
      barbershop_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
      bonus_type TEXT NOT NULL, -- commission_discount, fee_credit, plan_credit
      title TEXT NOT NULL,
      discount_percent REAL NOT NULL DEFAULT 0,
      credit_cents INTEGER NOT NULL DEFAULT 0,
      remaining_credit_cents INTEGER NOT NULL DEFAULT 0,
      bonus_months INTEGER NOT NULL DEFAULT 0,
      target_plan_code TEXT,
      notes TEXT DEFAULT '',
      expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      granted_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gdpr_consent_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      subject_email TEXT NOT NULL,
      consent_type TEXT NOT NULL, -- privacy_terms, marketing, cookies, portfolio_image
      granted INTEGER NOT NULL, -- 1 granted, 0 withdrawn
      policy_version TEXT NOT NULL,
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_gdpr_consent_logs_user
      ON gdpr_consent_logs(user_id, created_at);
  `);

  const safeAlterStatements = [
    `ALTER TABLE pending_registrations ADD COLUMN invite_token TEXT DEFAULT ''`,
    `ALTER TABLE pending_registrations ADD COLUMN email_code_hash TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE pending_registrations ADD COLUMN email_code_attempts INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE pending_registrations ADD COLUMN gdpr_accepted INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE pending_registrations ADD COLUMN marketing_consent INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE pending_registrations ADD COLUMN privacy_version TEXT NOT NULL DEFAULT '2026-12-v1'`,
    `ALTER TABLE users ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'`,
    `ALTER TABLE users ADD COLUMN terms_accepted_at TEXT`,
    `ALTER TABLE users ADD COLUMN privacy_policy_version TEXT DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN marketing_consent INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE users ADD COLUMN marketing_consent_at TEXT`,
    `ALTER TABLE users ADD COLUMN gdpr_consent_ip TEXT DEFAULT ''`,
    `ALTER TABLE barbershops ADD COLUMN accepted_payment_methods_json TEXT NOT NULL DEFAULT '["cash","card","bizum"]'`,
    `ALTER TABLE barbershops ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'`,
    `ALTER TABLE professionals ADD COLUMN accepted_payment_methods_json TEXT NOT NULL DEFAULT '["cash","card","bizum"]'`,
    `ALTER TABLE professionals ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'`,
    `ALTER TABLE bookings ADD COLUMN payment_method TEXT DEFAULT 'cash'`,
  ];
  for (const stmt of safeAlterStatements) {
    try {
      db.exec(stmt);
    } catch {
      // Column already exists
    }
  }

  const tplNow = new Date().toISOString();
  const insertTpl = db.prepare(
    `INSERT OR IGNORE INTO email_templates (code, name, subject, body, updated_at) VALUES (?, ?, ?, ?, ?)`
  );
  insertTpl.run(
    'booking_confirmed',
    'Reserva confirmada',
    'Tu reserva {{booking_code}} en MYBARBER ha sido confirmada',
    'Hola {{client_name}},\n\nTu cita ({{booking_code}}) para {{service_name}} el {{date_time}} está confirmada.\nConsulta o gestiona tus citas en https://mybarber.es\n\nEquipo MYBARBER',
    tplNow
  );
  insertTpl.run(
    'booking_canceled',
    'Reserva cancelada',
    'Cancelación de reserva {{booking_code}} — MYBARBER',
    'Hola {{client_name}},\n\nTu reserva {{booking_code}} ha sido cancelada y el horario ha quedado libre.\nPuedes volver a reservar cuando lo necesites en https://mybarber.es',
    tplNow
  );
  insertTpl.run(
    'welcome',
    'Bienvenida a MYBARBER',
    'Bienvenido a MYBARBER (mybarber.es)',
    'Hola {{client_name}},\n\nTu cuenta en MYBARBER ya está activa. Explora barberías, profesionales a domicilio y portfolios en https://mybarber.es',
    tplNow
  );
  insertTpl.run(
    'booking_reminder',
    'Recordatorio de cita',
    'Recordatorio: tienes una cita próxima ({{booking_code}})',
    'Hola {{client_name}},\n\nTe recordamos tu cita {{booking_code}} el {{date_time}}.\nGestiona tu reserva desde https://mybarber.es',
    tplNow
  );

  const setPlatformDefault = db.prepare('INSERT OR IGNORE INTO platform_settings (key, value) VALUES (?, ?)');
  setPlatformDefault.run('server_domain', process.env.SERVER_DOMAIN || 'mybarber.es');
  setPlatformDefault.run('public_https_port', process.env.PUBLIC_HTTPS_PORT || '443');
  setPlatformDefault.run('app_url', process.env.APP_URL || 'https://mybarber.es');
  setPlatformDefault.run('admin_domain', process.env.ADMIN_DOMAIN || 'admin.mybarber.es');
  setPlatformDefault.run('admin_email', process.env.ADMIN_EMAIL || '');
  setPlatformDefault.run('default_currency', 'EUR');
  setPlatformDefault.run('default_timezone', process.env.TZ || 'Europe/Madrid');
  setPlatformDefault.run('storage_driver', process.env.STORAGE_DRIVER || 'local');
  setPlatformDefault.run('reservation_hold_minutes', '15');
  setPlatformDefault.run('map_provider', 'openstreetmap_leaflet');
  setPlatformDefault.run('legal_controller_name', 'MYBARBER');
  setPlatformDefault.run('legal_tax_id', '');
  setPlatformDefault.run('legal_address', 'España');
  setPlatformDefault.run('legal_dpo_email', 'privacidad@mybarber.es');
  setPlatformDefault.run('legal_retention_months', '36');
  setPlatformDefault.run('privacy_policy_version', CURRENT_PRIVACY_VERSION);
  setPlatformDefault.run('google_site_verification', '');

  db.prepare(`INSERT OR IGNORE INTO smtp_settings (id, from_address, from_name, updated_at) VALUES (1, 'no-reply@mybarber.es', 'MYBARBER', ?)`).run(tplNow);

  // Migrar dominio anterior amrani09.ddns.net -> mybarber.es y puerto legacy 5687 -> 443 en bases existentes
  db.prepare(`UPDATE platform_settings SET value = REPLACE(value, 'amrani09.ddns.net', 'mybarber.es') WHERE value LIKE '%amrani09.ddns.net%'`).run();
  db.prepare(`UPDATE platform_settings SET value = '443' WHERE key = 'public_https_port' AND value = '5687'`).run();
  db.prepare(`UPDATE platform_settings SET value = REPLACE(value, ':5687', '') WHERE key = 'app_url' AND value LIKE '%:5687%'`).run();
  db.prepare(`UPDATE platform_settings SET value = 'openstreetmap_leaflet' WHERE key = 'map_provider' AND value = 'google_maps'`).run();
  db.prepare(`UPDATE smtp_settings SET from_address = REPLACE(from_address, 'amrani09.ddns.net', 'mybarber.es') WHERE from_address LIKE '%amrani09.ddns.net%'`).run();
  db.prepare(`UPDATE email_templates SET subject = REPLACE(subject, 'amrani09.ddns.net', 'mybarber.es'), body = REPLACE(body, 'amrani09.ddns.net', 'mybarber.es') WHERE subject LIKE '%amrani09.ddns.net%' OR body LIKE '%amrani09.ddns.net%'`).run();

  seedInitialData();
}

function seedInitialData(): void {
  const planCount = (db.prepare('SELECT COUNT(*) as c FROM subscription_plans').get() as { c: number }).c;
  if (planCount > 0) return;

  const now = new Date().toISOString();

  // Platform settings for mybarber.es
  const setSetting = db.prepare('INSERT OR IGNORE INTO platform_settings (key, value) VALUES (?, ?)');
  setSetting.run('server_domain', 'mybarber.es');
  setSetting.run('default_currency', 'EUR');
  setSetting.run('default_timezone', 'Europe/Madrid');
  setSetting.run('map_provider', 'openstreetmap_leaflet');

  db.prepare(`INSERT OR IGNORE INTO smtp_settings (id, from_address, from_name, updated_at) VALUES (1, 'no-reply@mybarber.es', 'MYBARBER', ?)`).run(now);

  // Plans
  const insertPlan = db.prepare(`
    INSERT INTO subscription_plans (id, code, name, tagline, monthly_price_cents, vat_rate, max_branches, max_professionals, storage_quota_mb, features_json)
    VALUES (?, ?, ?, ?, ?, 21.0, ?, ?, ?, ?)
  `);
  insertPlan.run('plan_free', 'free', 'FREE', 'Para barberías individuales que comienzan', 0, 1, 2, 500, JSON.stringify(['Agenda básica', 'Reservas online', 'Perfil público', 'Valoraciones verificadas']));
  insertPlan.run('plan_pro', 'pro', 'PRO', 'Para barberías en crecimiento', 2490, 1, 5, 5120, JSON.stringify(['Reservas ilimitadas', 'Gestión de asientos', 'Promociones y cupones', 'Fidelización de clientes', 'Estadísticas en tiempo real']));
  insertPlan.run('plan_business', 'business', 'BUSINESS', 'Para equipos consolidados y alta demanda', 3990, 3, 15, 20480, JSON.stringify(['Hasta 3 sucursales', 'Analítica avanzada de demanda', 'Campañas y lista de espera inteligente', 'Informes financieros exportables']));
  insertPlan.run('plan_enterprise', 'enterprise', 'ENTERPRISE', 'Para cadenas multi-sucursal y franquicias', 6990, 99, 999, 102400, JSON.stringify(['Sucursales y profesionales ilimitados', 'API dedicada y webhooks', 'Gestión centralizada multi-sede', 'Soporte prioritario 24/7']));

  // Commission rules
  const insertComm = db.prepare(`
    INSERT INTO commission_rules (id, scope, target_id, label, new_client_percent, recurring_client_percent, direct_agenda_percent)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertComm.run('comm_global', 'global', null, 'Comisión Marketplace Estándar', 10.0, 4.0, 0.0);
  insertComm.run('comm_home', 'home_service', null, 'Profesionales a Domicilio', 12.0, 5.0, 0.0);

  // Create seeded marketplace accounts (no plaintext passwords exposed; users can register or superadmin can delegate)
  const makePlaceholderHash = () => hashPassword(crypto.randomBytes(32).toString('hex'));
  const insertUser = db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, phone, avatar_url, role, loyalty_points, preferred_cut_notes, default_city, gdpr_consent_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run('usr_shop1_owner', 'direccion@navajaroble.es', makePlaceholderHash(), 'Carlos Navarro', '+34 611 204 810', '/src/assets/images/pro_portrait_one_1796481143839.jpg', 'barbershop_admin', 0, '', 'Madrid', now, now);
  insertUser.run('usr_shop2_owner', 'contacto@atelierbarber.es', makePlaceholderHash(), 'Elena Vázquez', '+34 622 390 112', '/src/assets/images/pro_portrait_two_1796481145204.jpg', 'barbershop_admin', 0, '', 'Barcelona', now, now);
  insertUser.run('usr_pro_javier', 'javier.morales@mybarber.es', makePlaceholderHash(), 'Javier Morales', '+34 633 882 104', '/src/assets/images/pro_portrait_one_1796481143839.jpg', 'barber', 0, '', 'Madrid', now, now);
  insertUser.run('usr_pro_sarah', 'sarah.martin@mybarber.es', makePlaceholderHash(), 'Sarah Martín', '+34 644 712 390', '/src/assets/images/pro_portrait_two_1796481145204.jpg', 'independent_pro', 0, '', 'Madrid', now, now);
  insertUser.run('usr_pro_mateo', 'mateo.ruiz@mybarber.es', makePlaceholderHash(), 'Mateo Ruiz', '+34 655 119 402', null, 'barber', 0, '', 'Barcelona', now, now);
  insertUser.run('usr_pro_hugo', 'hugo.domicilio@mybarber.es', makePlaceholderHash(), 'Hugo Delgado', '+34 666 502 918', null, 'independent_pro', 0, '', 'Valencia', now, now);
  insertUser.run('usr_client_demo', 'david.serrano@ejemplo.es', makePlaceholderHash(), 'David Serrano', '+34 677 310 225', null, 'client', 240, 'Degradado medio a cero, textura arriba con tijera, perfilado natural sin navaja en cuello.', 'Madrid', now, now);

  // Barbershops
  const insertShop = db.prepare(`
    INSERT INTO barbershops (id, owner_user_id, slug, name, description, logo_url, cover_url, phone, email, instagram, plan_code, subscription_status, stripe_connected, status, rating_avg, rating_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, 'active', ?, ?, ?)
  `);
  insertShop.run(
    'shop_navaja', 'usr_shop1_owner', 'navaja-y-roble-madrid', 'Navaja & Roble Barbería',
    'Sastrería capilar masculina en el corazón de Chamberí y Salamanca. Especialistas en skin fades geométricos, arreglo de barba con toalla caliente y ritual clásico con navaja japonesa.',
    '/src/assets/images/hero_barbershop_studio_1796481143731.jpg',
    '/src/assets/images/hero_barbershop_studio_1796481143731.jpg',
    '+34 910 482 310', 'hola@navajaroble.es', '@navajaroble', 'business', 4.9, 142, now
  );
  insertShop.run(
    'shop_atelier', 'usr_shop2_owner', 'atelier-barber-eixample', 'Atelier Barber Eixample',
    'Estudio contemporáneo de peluquería y barbería unisex en Barcelona. Diagnóstico capilar, cortes de autor y técnicas de textura moderna.',
    '/src/assets/images/barber_fade_work_1796481143533.jpg',
    '/src/assets/images/barber_beard_trim_1796481145808.jpg',
    '+34 932 819 405', 'citas@atelierbarber.es', '@atelierbarberbcn', 'pro', 4.8, 89, now
  );

  // Branches
  const defaultHours = JSON.stringify({
    mon: '09:30-20:30', tue: '09:30-20:30', wed: '09:30-20:30',
    thu: '09:30-21:00', fri: '09:30-21:00', sat: '10:00-19:00', sun: 'closed'
  });
  const insertBranch = db.prepare(`
    INSERT INTO branches (id, barbershop_id, name, address_line, city, postal_code, latitude, longitude, phone, opening_hours_json, is_primary)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertBranch.run('br_navaja_chamberi', 'shop_navaja', 'Sede Chamberí (Central)', 'Calle de Ponzano, 48', 'Madrid', '28003', 40.4402, -3.6991, '+34 910 482 310', defaultHours, 1);
  insertBranch.run('br_navaja_salamanca', 'shop_navaja', 'Sede Salamanca', 'Calle de Velázquez, 92', 'Madrid', '28006', 40.4328, -3.6836, '+34 910 482 311', defaultHours, 0);
  insertBranch.run('br_atelier_eixample', 'shop_atelier', 'Sede Eixample', 'Carrer d’Enric Granados, 64', 'Barcelona', '08008', 41.3905, 2.1566, '+34 932 819 405', defaultHours, 1);

  // Professionals
  const insertPro = db.prepare(`
    INSERT INTO professionals (id, user_id, slug, display_name, avatar_url, bio, years_experience, specialties_json, languages_json, work_mode, is_independent, is_verified, home_service_enabled, home_base_city, home_base_lat, home_base_lng, max_radius_km, travel_fee_cents, min_advance_minutes, coverage_zones_json, stripe_connected, rating_avg, rating_count, completed_services_count, badges_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
  `);
  insertPro.run(
    'pro_javier', 'usr_pro_javier', 'javier-morales', 'Javier Morales',
    '/src/assets/images/pro_portrait_one_1796481143839.jpg',
    'Master Barber con 9 años de trayectoria en Madrid y Londres. Especialista en Skin Fades de precisión, perfilado geométrico y rituales de barba tradicional.',
    9, JSON.stringify(['Degradados', 'Barba', 'Corte Clásico']), JSON.stringify(['Español', 'Inglés']),
    'hybrid', 0, 1, 'Madrid', 40.4402, -3.6991, 10, 1200, 90,
    JSON.stringify(['Chamberí', 'Salamanca', 'Centro', 'Chamartín']),
    4.95, 118, 840,
    JSON.stringify(['Profesional verificado', 'Especialista en degradados', 'Puntualidad destacada', 'Más reservado']),
    now
  );
  insertPro.run(
    'pro_sarah', 'usr_pro_sarah', 'sarah-martin', 'Sarah Martín',
    '/src/assets/images/pro_portrait_two_1796481145204.jpg',
    'Estilista y barbera independiente. Combina tijera de precisión, cortes modernos de tendencia y atención privada a domicilio en Madrid centro.',
    7, JSON.stringify(['Corte Moderno', 'Transformación', 'Degradados']), JSON.stringify(['Español', 'Inglés', 'Francés']),
    'home', 1, 1, 'Madrid', 40.4189, -3.7026, 15, 1000, 60,
    JSON.stringify(['Centro', 'Retiro', 'Moncloa', 'Arganzuela', 'Chamberí']),
    4.92, 76, 512,
    JSON.stringify(['Profesional verificado', 'Mejor valorado', 'Profesional recomendado']),
    now
  );
  insertPro.run(
    'pro_mateo', 'usr_pro_mateo', 'mateo-ruiz', 'Mateo Ruiz',
    '/src/assets/images/barber_beard_trim_1796481145808.jpg',
    'Especialista en arreglo de barba, afeitado clásico a navaja y cortes ejecutivos en el Eixample de Barcelona.',
    6, JSON.stringify(['Barba', 'Corte Clásico']), JSON.stringify(['Español', 'Catalán']),
    'shop', 0, 0, 'Barcelona', 41.3905, 2.1566, 0, 0, 30,
    JSON.stringify([]),
    4.84, 64, 390,
    JSON.stringify(['Profesional verificado', 'Especialista en barba']),
    now
  );
  insertPro.run(
    'pro_hugo', 'usr_pro_hugo', 'hugo-delgado', 'Hugo Delgado',
    '/src/assets/images/barber_home_kit_1796481144294.jpg',
    'Barbero a domicilio 100% móvil en Valencia área metropolitana. Llevo maletín profesional esterilizado, sillón portátil opcional y productos orgánicos.',
    5, JSON.stringify(['Degradados', 'Barba', 'Corte Moderno']), JSON.stringify(['Español']),
    'home', 1, 1, 'Valencia', 39.4699, -0.3763, 18, 900, 60,
    JSON.stringify(['Ciutat Vella', 'Ruzafa', 'Benimaclet', 'Campanar']),
    4.88, 51, 295,
    JSON.stringify(['Profesional verificado', 'Puntualidad destacada']),
    now
  );

  // Employees linking pros to shops (Javier works in Navaja & Roble, Mateo in Atelier)
  const insertEmp = db.prepare(`INSERT INTO employees (id, barbershop_id, branch_id, professional_id, role_title) VALUES (?, ?, ?, ?, ?)`);
  insertEmp.run('emp_javier_chamberi', 'shop_navaja', 'br_navaja_chamberi', 'pro_javier', 'Director Técnico / Master Barber');
  insertEmp.run('emp_mateo_eixample', 'shop_atelier', 'br_atelier_eixample', 'pro_mateo', 'Especialista en Barba');

  // Services
  const insertSvc = db.prepare(`
    INSERT INTO services (id, barbershop_id, professional_id, category, name, description, duration_minutes, prep_buffer_minutes, cleanup_buffer_minutes, price_cents, modality, requires_deposit, deposit_percent)
    VALUES (?, ?, ?, ?, ?, ?, ?, 5, 5, ?, ?, ?, ?)
  `);
  insertSvc.run('svc_skin_fade', 'shop_navaja', 'pro_javier', 'Degradados', 'Skin Fade + Styling', 'Degradado a cero milimétrico con acabado texturizado y lavado energizante.', 40, 2400, 'both', 0, 0);
  insertSvc.run('svc_corte_barba', 'shop_navaja', 'pro_javier', 'Barba', 'Ritual Corte + Barba Completa', 'Corte personalizado, perfilado de barba con vapor, toalla caliente y bálsamo.', 60, 3800, 'both', 1, 25);
  insertSvc.run('svc_barba_express', 'shop_navaja', null, 'Barba', 'Diseño y Perfilado de Barba', 'Marcado de contornos a navaja, rebaje equilibrado y aceite hidratante.', 30, 1800, 'shop', 0, 0);
  insertSvc.run('svc_sarah_home_cut', null, 'pro_sarah', 'Corte Moderno', 'Corte de Autor a Domicilio', 'Asesoría de visagismo y corte a tijera/máquina en la comodidad de tu domicilio.', 45, 3500, 'home', 1, 30);
  insertSvc.run('svc_sarah_transform', null, 'pro_sarah', 'Transformación', 'Cambio de Look Integral', 'Rediseño completo de cabello y barba adaptado a tu fisionomía.', 70, 5200, 'home', 1, 30);
  insertSvc.run('svc_mateo_clasico', 'shop_atelier', 'pro_mateo', 'Corte Clásico', 'Corte Ejecutivo a Tijera', 'Corte clásico estructurado con acabado natural y masaje capilar.', 45, 2800, 'shop', 0, 0);
  insertSvc.run('svc_mateo_barba', 'shop_atelier', 'pro_mateo', 'Barba', 'Afeitado Tradicional a Navaja', 'Ritual de tres toallas calientes, espuma artesanal y aftershave calmante.', 35, 2200, 'shop', 0, 0);
  insertSvc.run('svc_hugo_domicilio', null, 'pro_hugo', 'Degradados', 'Fade & Barba a Domicilio (Valencia)', 'Servicio completo con equipamiento esterilizado portátil y limpieza garantizada.', 50, 3200, 'home', 1, 25);

  // Seats
  const insertSeat = db.prepare(`
    INSERT INTO seats (id, barbershop_id, branch_id, code, name, status, allowed_professional_ids_json, allowed_service_ids_json)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
  `);
  insertSeat.run('seat_nav_1', 'shop_navaja', 'br_navaja_chamberi', 'SILLON-01', 'Sillón Takara Belmont #1', JSON.stringify(['pro_javier']), JSON.stringify(['svc_skin_fade', 'svc_corte_barba', 'svc_barba_express']));
  insertSeat.run('seat_nav_2', 'shop_navaja', 'br_navaja_chamberi', 'SILLON-02', 'Sillón Takara Belmont #2', JSON.stringify(['pro_javier']), JSON.stringify(['svc_skin_fade', 'svc_corte_barba', 'svc_barba_express']));
  insertSeat.run('seat_ate_1', 'shop_atelier', 'br_atelier_eixample', 'PUESTO-A1', 'Estación Eixample #1', JSON.stringify(['pro_mateo']), JSON.stringify(['svc_mateo_clasico', 'svc_mateo_barba']));

  // Weekly schedules (Mon-Sat for all 4 pros + Sunday afternoon for Sarah & Hugo)
  const insertSched = db.prepare(`
    INSERT INTO schedules (id, professional_id, branch_id, weekday, start_time, end_time, break_start, break_end)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (let d = 1; d <= 6; d++) {
    insertSched.run(`sch_jav_${d}`, 'pro_javier', 'br_navaja_chamberi', d, '09:30', '20:30', '14:00', '15:00');
    insertSched.run(`sch_sar_${d}`, 'pro_sarah', null, d, '10:00', '21:00', '14:30', '15:30');
    insertSched.run(`sch_mat_${d}`, 'pro_mateo', 'br_atelier_eixample', d, '10:00', '20:00', '14:00', '15:00');
    insertSched.run(`sch_hug_${d}`, 'pro_hugo', null, d, '09:00', '21:00', '14:00', '15:30');
  }
  insertSched.run('sch_sar_0', 'pro_sarah', null, 0, '11:00', '18:00', null, null);
  insertSched.run('sch_hug_0', 'pro_hugo', null, 0, '10:00', '19:00', null, null);

  // Portfolio items using our generated local images
  const insertPort = db.prepare(`
    INSERT INTO portfolio_items (id, professional_id, barbershop_id, service_id, media_type, category, title, description, media_url, thumbnail_url, is_featured, sort_order, views_count, likes_count, created_at)
    VALUES (?, ?, ?, ?, 'image', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPort.run('port_1', 'pro_javier', 'shop_navaja', 'svc_skin_fade', 'Degradados', 'Mid Skin Fade & Crop Texturizado', 'Transición limpia de 0.0mm a textura superior trabajada a navaja dentada.', '/src/assets/images/barber_fade_work_1796481143533.jpg', '/src/assets/images/barber_fade_work_1796481143533.jpg', 1, 1, 1420, 184, now);
  insertPort.run('port_2', 'pro_javier', 'shop_navaja', 'svc_corte_barba', 'Espacio', 'Estaciones de Nogal en Chamberí', 'Nuestra zona principal en Calle Ponzano 48 equipada con iluminación natural y sillones japoneses.', '/src/assets/images/hero_barbershop_studio_1796481143731.jpg', '/src/assets/images/hero_barbershop_studio_1796481143731.jpg', 1, 2, 980, 121, now);
  insertPort.run('port_3', 'pro_mateo', 'shop_atelier', 'svc_mateo_barba', 'Barba', 'Esculpido de Barba Clásica a Tijera', 'Perfilado de pómulos respetando la densidad natural del rostro e hidratación profunda.', '/src/assets/images/barber_beard_trim_1796481145808.jpg', '/src/assets/images/barber_beard_trim_1796481145808.jpg', 1, 1, 865, 97, now);
  insertPort.run('port_4', 'pro_sarah', null, 'svc_sarah_home_cut', 'A Domicilio', 'Kit Móvil Esterilizado de Precisión', 'Equipamiento inalámbrico y aceites orgánicos para servicios privados en domicilio y hotel.', '/src/assets/images/barber_home_kit_1796481144294.jpg', '/src/assets/images/barber_home_kit_1796481144294.jpg', 1, 1, 740, 110, now);
  insertPort.run('port_5', 'pro_sarah', null, 'svc_sarah_transform', 'Corte Moderno', 'Estudio & Visagismo Personalizado', 'Sesión editorial enfocada en caída natural, volumen y fácil mantenimiento diario.', '/src/assets/images/pro_portrait_two_1796481145204.jpg', '/src/assets/images/pro_portrait_two_1796481145204.jpg', 0, 2, 530, 64, now);
  insertPort.run('port_6', 'pro_hugo', null, 'svc_hugo_domicilio', 'A Domicilio', 'Servicio Express Domicilio Valencia', 'Preparación completa para eventos y ejecutivos sin desplazamientos.', '/src/assets/images/barber_home_kit_1796481144294.jpg', '/src/assets/images/barber_home_kit_1796481144294.jpg', 0, 1, 412, 52, now);

  // Promotions
  const futureEnd = new Date(Date.now() + 30 * 86400000).toISOString();
  const insertPromo = db.prepare(`
    INSERT INTO promotions (id, barbershop_id, professional_id, title, description, discount_percent, coupon_code, is_last_minute, starts_at, ends_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPromo.run('promo_1', 'shop_navaja', null, 'Primera Visita Chamberí (-15%)', 'Descuento de bienvenida en tu primer Skin Fade o Ritual de Barba.', 15, 'CHAMBERI15', 0, now, futureEnd);
  insertPromo.run('promo_2', null, 'pro_sarah', 'Oferta Última Hora Domicilio (-10%)', 'Reserva en las próximas 2 horas dentro de Madrid Centro.', 10, 'DOMICILIO10', 1, now, futureEnd);

  // Completed booking + verified reviews so reputation & financial data are real from start
  const pastStart = new Date(Date.now() - 3 * 86400000).toISOString();
  const pastEnd = new Date(Date.now() - 3 * 86400000 + 40 * 60000).toISOString();
  const insertBooking = db.prepare(`
    INSERT INTO bookings (id, booking_code, client_user_id, barbershop_id, branch_id, professional_id, seat_id, service_id, modality, source, status, starts_at, ends_at, service_price_cents, travel_fee_cents, discount_cents, total_cents, commission_percent, platform_fee_cents, seller_net_cents, payment_mode, payment_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'paid', ?)
  `);
  insertBooking.run('bkg_seed_1', 'MB-849201', 'usr_client_demo', 'shop_navaja', 'br_navaja_chamberi', 'pro_javier', 'seat_nav_1', 'svc_skin_fade', 'shop', 'marketplace', pastStart, pastEnd, 2400, 0, 2400, 10.0, 240, 2160, 'online_full', pastStart);
  insertBooking.run('bkg_seed_2', 'MB-849202', 'usr_client_demo', null, null, 'pro_sarah', null, 'svc_sarah_home_cut', 'home', 'marketplace', pastStart, pastEnd, 3500, 1000, 4500, 12.0, 540, 3960, 'home_prepaid', pastStart);

  const insertPay = db.prepare(`
    INSERT INTO payments (id, booking_id, barbershop_id, type, idempotency_key, provider, provider_intent_id, amount_cents, platform_fee_cents, seller_net_cents, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'stripe', ?, ?, ?, ?, 'succeeded', ?)
  `);
  insertPay.run('pay_seed_1', 'bkg_seed_1', 'shop_navaja', 'booking', 'idem_seed_1', 'pi_mybarber_seed_1', 2400, 240, 2160, pastStart);
  insertPay.run('pay_seed_2', 'bkg_seed_2', null, 'booking', 'idem_seed_2', 'pi_mybarber_seed_2', 4500, 540, 3960, pastStart);
  insertPay.run('pay_seed_sub1', null, 'shop_navaja', 'subscription', 'idem_sub_navaja', 'in_mybarber_sub_1', 3990, 3990, 0, pastStart);
  insertPay.run('pay_seed_sub2', null, 'shop_atelier', 'subscription', 'idem_sub_atelier', 'in_mybarber_sub_2', 2490, 2490, 0, pastStart);

  const insertRev = db.prepare(`
    INSERT INTO reviews (id, booking_id, client_user_id, professional_id, barbershop_id, overall_rating, quality_rating, punctuality_rating, value_rating, hygiene_rating, home_comfort_rating, comment, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertRev.run('rev_seed_1', 'bkg_seed_1', 'usr_client_demo', 'pro_javier', 'shop_navaja', 5, 5, 5, 5, 5, null, 'Degradado impecable, puntualidad exacta en Sillón #1 y ambiente espectacular en Chamberí.', pastStart);
  insertRev.run('rev_seed_2', 'bkg_seed_2', 'usr_client_demo', 'pro_sarah', null, 5, 5, 5, 5, 5, 5, 'Servicio a domicilio súper cómodo y limpio. Llegó 5 minutos antes con todo el material esterilizado.', pastStart);

  const bonusExp = new Date(Date.now() + 90 * 86400000).toISOString();
  const insertBonus = db.prepare(`
    INSERT OR IGNORE INTO barbershop_bonuses (id, barbershop_id, bonus_type, title, discount_percent, credit_cents, remaining_credit_cents, bonus_months, target_plan_code, notes, expires_at, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  insertBonus.run('bon_seed_navaja', 'shop_navaja', 'commission_discount', 'Bono Partner Fundador (-25% comisión)', 25, 0, 0, 0, null, 'Reducción comercial del 25% sobre comisiones marketplace.', bonusExp, now);
  insertBonus.run('bon_seed_atelier', 'shop_atelier', 'fee_credit', 'Crédito Promocional Lanzamiento (20 €)', 0, 2000, 2000, 0, null, 'Saldo bonificado para cubrir comisiones de plataforma.', bonusExp, now);
}
