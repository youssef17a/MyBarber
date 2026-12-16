import express, { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import nodemailer from 'nodemailer';
import { db } from './db.ts';
import {
  SERVER_DOMAIN,
  PUBLIC_HTTPS_PORT,
  PUBLIC_BASE_URL,
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
  CURRENT_COOKIE_VERSION,
  PORTFOLIO_UPLOADS_DIR,
  PROFILE_UPLOADS_DIR,
  getLocalDateStr,
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  signMfaTicket,
  verifyMfaTicket,
  signRegEmailTicket,
  verifyRegEmailTicket,
  generateSixDigitCode,
  hashEmailOtpCode,
  verifyEmailOtpCode,
  encryptSecret,
  decryptSecret,
  getStripeClient,
  detectRealMediaMime,
  SessionPayload,
} from './config.ts';
import {
  buildOtpAuthUri,
  generateBase32Secret,
  generateQrDataUrl,
  generateRecoveryCodes,
  hashRecoveryCode,
  verifyTotpCode,
} from './mfa.ts';
import {
  calculateHomeServiceQuote,
  calculateHomeServiceQuoteAsync,
  expireStaleBookingLocks,
  geocodeAddressWithFallback,
  getAvailableSlots,
  haversineKm,
  repairMisplacedDefaultCoords,
} from './availability.ts';
import { buildOpenApiSpec } from './openapi.ts';
import { broadcastToUsers, getOnlineUserIds } from './chatWs.ts';
import {
  buildLogicalJsonExport,
  createFullBackupArchive,
  getBackupInventory,
  restoreFromBackupArchive,
} from './backup.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const authRateBuckets = new Map<string, number[]>();
function checkAuthRateLimit(bucketKey: string, maxAttempts = 15, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const recent = (authRateBuckets.get(bucketKey) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxAttempts) {
    authRateBuckets.set(bucketKey, recent);
    return false;
  }
  recent.push(now);
  authRateBuckets.set(bucketKey, recent);
  if (authRateBuckets.size > 5000) {
    for (const [k, list] of authRateBuckets.entries()) {
      if (!list.some((ts) => now - ts < windowMs)) authRateBuckets.delete(k);
    }
  }
  return true;
}

interface AuthRequest extends Request {
  session?: SessionPayload;
}

function logAudit(
  actorUserId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  reason: string | null = null,
  metadata: Record<string, unknown> = {},
  delegatedTargetUserId: string | null = null
) {
  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, delegated_target_user_id, action, entity_type, entity_id, reason, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aud_${crypto.randomUUID()}`,
    actorUserId,
    delegatedTargetUserId,
    action,
    entityType,
    entityId,
    reason,
    JSON.stringify(metadata),
    new Date().toISOString()
  );
}

function notifyUser(userId: string, eventType: string, title: string, body: string, channel = 'in_app') {
  db.prepare(
    `INSERT INTO notifications (id, user_id, channel, event_type, title, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(`ntf_${crypto.randomUUID()}`, userId, channel, eventType, title, body, new Date().toISOString());
}

function recordGdprConsent(params: {
  userId?: string | null;
  email: string;
  consentType: 'privacy_terms' | 'marketing' | 'cookies' | 'portfolio_image';
  granted: boolean;
  policyVersion?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  db.prepare(
    `INSERT INTO gdpr_consent_logs (id, user_id, subject_email, consent_type, granted, policy_version, ip_address, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `gcl_${crypto.randomUUID()}`,
    params.userId ?? null,
    params.email.trim().toLowerCase(),
    params.consentType,
    params.granted ? 1 : 0,
    params.policyVersion || CURRENT_PRIVACY_VERSION,
    (params.ipAddress || '').slice(0, 64),
    (params.userAgent || '').slice(0, 220),
    new Date().toISOString()
  );
}

function getPlatformConfig(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM platform_settings').all() as Array<{ key: string; value: string }>;
  const defaultAppUrl =
    PUBLIC_HTTPS_PORT !== 443 ? `https://${SERVER_DOMAIN}:${PUBLIC_HTTPS_PORT}` : `https://${SERVER_DOMAIN}`;
  const map: Record<string, string> = {
    server_domain: SERVER_DOMAIN,
    public_https_port: String(PUBLIC_HTTPS_PORT),
    app_url: defaultAppUrl,
    admin_domain: `admin.${SERVER_DOMAIN}`,
    admin_email: '',
    default_currency: 'EUR',
    default_timezone: 'Europe/Madrid',
    storage_driver: 'local',
    reservation_hold_minutes: '15',
    map_provider: 'openstreetmap_leaflet',
    legal_controller_name: 'MYBARBER',
    legal_tax_id: '',
    legal_address: 'España',
    legal_dpo_email: `privacidad@${SERVER_DOMAIN}`,
    legal_retention_months: '36',
    privacy_policy_version: CURRENT_PRIVACY_VERSION,
    google_site_verification: '',
  };
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

function dispatchSmtpTemplateAsync(toEmail: string, templateCode: string, vars: Record<string, string>) {
  setImmediate(async () => {
    try {
      const cfg = db.prepare('SELECT * FROM smtp_settings WHERE id = 1').get() as
        | {
            host: string;
            port: number;
            username: string;
            encrypted_password: string;
            encryption: string;
            from_address: string;
            from_name: string;
          }
        | undefined;
      if (!cfg || !cfg.host || !toEmail) return;
      const tpl = db.prepare('SELECT subject, body FROM email_templates WHERE code = ?').get(templateCode) as
        | { subject: string; body: string }
        | undefined;
      if (!tpl) return;

      const runtimeCfg = getPlatformConfig();
      const activeDomain = runtimeCfg.server_domain || SERVER_DOMAIN;
      const replaceVars = (txt: string) =>
        Object.entries({ domain: activeDomain, ...vars }).reduce(
          (acc, [k, v]) => acc.replaceAll(`{{${k}}}`, v),
          txt
        );

      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.encryption === 'ssl' || cfg.port === 465,
        requireTLS: cfg.encryption === 'tls',
        auth: cfg.username ? { user: cfg.username, pass: decryptSecret(cfg.encrypted_password) } : undefined,
      });
      await transporter.sendMail({
        from: `"${cfg.from_name || 'MYBARBER'}" <${cfg.from_address || `no-reply@${activeDomain}`}>`,
        to: toEmail,
        subject: replaceVars(tpl.subject),
        text: replaceVars(tpl.body),
      });
    } catch {
      // Background email errors do not block core booking transactions
    }
  });
}

const INVITE_ROLE_LABELS: Record<'client' | 'barbershop_admin' | 'independent_pro', string> = {
  client: 'Cliente',
  barbershop_admin: 'Barbería / Peluquería',
  independent_pro: 'Peluquero a domicilio',
};

const VALID_PAYMENT_METHODS = ['cash', 'card', 'bizum'] as const;
type PaymentMethodCode = (typeof VALID_PAYMENT_METHODS)[number];

function parseAcceptedMethods(jsonStr: unknown): PaymentMethodCode[] {
  if (Array.isArray(jsonStr)) {
    const filtered = jsonStr.filter((m): m is PaymentMethodCode =>
      VALID_PAYMENT_METHODS.includes(String(m) as PaymentMethodCode)
    );
    return filtered.length ? Array.from(new Set(filtered)) : ['cash', 'card', 'bizum'];
  }
  if (typeof jsonStr === 'string' && jsonStr.trim()) {
    try {
      const parsed = JSON.parse(jsonStr);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter((m): m is PaymentMethodCode =>
          VALID_PAYMENT_METHODS.includes(String(m) as PaymentMethodCode)
        );
        if (filtered.length) return Array.from(new Set(filtered));
      }
    } catch {
      // Fallback to default
    }
  }
  return ['cash', 'card', 'bizum'];
}

function normalizePaymentMethodsInput(val: unknown): PaymentMethodCode[] | null {
  if (!Array.isArray(val)) return null;
  const cleaned = Array.from(
    new Set(
      val
        .map((x) => String(x).trim().toLowerCase())
        .filter((x): x is PaymentMethodCode => VALID_PAYMENT_METHODS.includes(x as PaymentMethodCode))
    )
  );
  return cleaned;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function resolveInviteBaseUrl(): string {
  const runtimeCfg = getPlatformConfig();
  const configured = (runtimeCfg.app_url || '').trim().replace(/\/+$/, '');
  return configured || PUBLIC_BASE_URL;
}

async function trySendInvitationEmail(params: {
  toEmail: string;
  role: 'client' | 'barbershop_admin' | 'independent_pro';
  inviteUrl: string;
  customMessage?: string;
}): Promise<{ sent: boolean; error: string }> {
  const cfg = db.prepare('SELECT * FROM smtp_settings WHERE id = 1').get() as
    | {
        host: string;
        port: number;
        username: string;
        encrypted_password: string;
        encryption: string;
        from_address: string;
        from_name: string;
      }
    | undefined;

  if (!cfg || !cfg.host) {
    return { sent: false, error: 'SMTP no configurado todavía. Puedes copiar y compartir el enlace manualmente.' };
  }

  const pass = decryptSecret(cfg.encrypted_password);
  if (cfg.username && cfg.encrypted_password && !pass) {
    return { sent: false, error: 'La contraseña SMTP guardada no pudo descifrarse.' };
  }

  const roleLabel = INVITE_ROLE_LABELS[params.role] || params.role;
  const cleanMsg = (params.customMessage || '').trim();
  const runtimeCfg = getPlatformConfig();
  const activeDomain = runtimeCfg.server_domain || SERVER_DOMAIN;

  const textBody = [
    `Hola,`,
    ``,
    `Has recibido una invitación del administrador de MYBARBER (${activeDomain}) para unirte como ${roleLabel}.`,
    ...(cleanMsg ? ['', `Mensaje del administrador: ${cleanMsg}`] : []),
    ``,
    `Completa tu registro verificando tu correo electrónico en este enlace:`,
    params.inviteUrl,
    ``,
    `Este enlace caduca en 7 días.`,
    `Equipo MYBARBER`,
  ].join('\n');

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #121316; background: #ffffff; border: 1px solid #E6E5E1; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #121316;">Invitación oficial a MYBARBER</h2>
      <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.5; color: #525866;">
        El administrador de <strong>MYBARBER</strong> te ha invitado a unirte a la plataforma como
        <strong style="color: #121316;">${escapeHtml(roleLabel)}</strong>.
      </p>
      ${
        cleanMsg
          ? `<div style="margin: 14px 0; padding: 12px 14px; background: #FAF7F2; border: 1px solid #E8DFD1; border-radius: 8px; font-size: 13px; color: #121316;">${escapeHtml(cleanMsg)}</div>`
          : ''
      }
      <p style="margin: 20px 0;">
        <a href="${escapeHtml(params.inviteUrl)}" style="display: inline-block; padding: 12px 20px; background: #121316; color: #ffffff; text-decoration: none; border-radius: 8px; font-size: 14px; font-weight: 600;">
          Aceptar invitación y crear cuenta
        </a>
      </p>
      <p style="margin: 0 0 8px; font-size: 12px; color: #525866;">
        Si el botón no funciona, copia este enlace en tu navegador:<br />
        <span style="word-break: break-all; color: #121316;">${escapeHtml(params.inviteUrl)}</span>
      </p>
      <p style="margin: 16px 0 0; font-size: 11px; color: #8A8F99;">
        Al registrarte recibirás un código de verificación por correo (y podrás activar MFA opcional desde tu panel). Enlace válido durante 7 días.
      </p>
    </div>
  `.trim();

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.encryption === 'ssl' || cfg.port === 465,
      requireTLS: cfg.encryption === 'tls',
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: cfg.username ? { user: cfg.username, pass } : undefined,
    });
    await transporter.sendMail({
      from: `"${cfg.from_name || 'MYBARBER'}" <${cfg.from_address || cfg.username || `no-reply@${activeDomain}`}>`,
      to: params.toEmail,
      subject: `Invitación a MYBARBER como ${roleLabel}`,
      text: textBody,
      html: htmlBody,
    });
    return { sent: true, error: '' };
  } catch (err) {
    return { sent: false, error: (err as Error).message || 'No se pudo enviar el correo SMTP.' };
  }
}

async function trySendApprovalStatusEmail(params: {
  toEmail: string;
  fullName: string;
  role: string;
  status: 'pending' | 'approved' | 'rejected' | 'approved_onboarding';
  shopName?: string;
  reason?: string;
}): Promise<{ sent: boolean; error: string }> {
  const cfg = db.prepare('SELECT * FROM smtp_settings WHERE id = 1').get() as
    | {
        host: string;
        port: number;
        username: string;
        encrypted_password: string;
        encryption: string;
        from_address: string;
        from_name: string;
      }
    | undefined;

  if (!cfg || !cfg.host) {
    return { sent: false, error: 'SMTP no configurado.' };
  }
  const pass = decryptSecret(cfg.encrypted_password);
  if (cfg.username && cfg.encrypted_password && !pass) {
    return { sent: false, error: 'La contraseña SMTP guardada no pudo descifrarse.' };
  }

  const runtimeCfg = getPlatformConfig();
  const activeDomain = runtimeCfg.server_domain || SERVER_DOMAIN;
  const baseUrl = resolveInviteBaseUrl();
  const roleLabel =
    params.role === 'barbershop_admin'
      ? 'Barbería / Peluquería'
      : params.role === 'independent_pro'
      ? 'Peluquero a domicilio'
      : 'Cuenta profesional';
  const businessRef = params.shopName ? ` (${params.shopName})` : '';

  let subject = `MYBARBER · Estado de tu solicitud`;
  let heading = 'Solicitud recibida';
  let bodyLines: string[] = [];

  if (params.status === 'pending') {
    subject = `Tu solicitud en MYBARBER está pendiente de aprobación`;
    heading = 'Solicitud pendiente de aprobación';
    bodyLines = [
      `Hola ${params.fullName},`,
      `Hemos recibido tu solicitud de alta como ${roleLabel}${businessRef} en MYBARBER (${activeDomain}).`,
      `Tu cuenta se encuentra actualmente pendiente de revisión y aprobación por el administrador de la plataforma.`,
      `Recibirás un correo electrónico de confirmación en cuanto tu acceso sea aprobado.`,
    ];
  } else if (params.status === 'approved') {
    subject = `Acceso aprobado en MYBARBER`;
    heading = '¡Acceso aprobado!';
    bodyLines = [
      `Hola ${params.fullName},`,
      `El administrador de MYBARBER ha aprobado tu solicitud como ${roleLabel}${businessRef}.`,
      `Ya puedes iniciar sesión con tu correo y contraseña en ${baseUrl} para configurar tus servicios y métodos de pago presenciales.`,
    ];
  } else if (params.status === 'approved_onboarding') {
    subject = `Alta activada en MYBARBER`;
    heading = 'Tu cuenta profesional ya está activa';
    bodyLines = [
      `Hola ${params.fullName},`,
      `El administrador de MYBARBER te ha dado de alta como ${roleLabel}${businessRef} en ${activeDomain}.`,
      `Ya puedes acceder a tu panel profesional en ${baseUrl} con tu correo electrónico y la contraseña facilitada.`,
    ];
  } else {
    subject = `Actualización sobre tu solicitud en MYBARBER`;
    heading = 'Solicitud no aprobada';
    bodyLines = [
      `Hola ${params.fullName},`,
      `Tu solicitud como ${roleLabel}${businessRef} en MYBARBER no ha sido aprobada en este momento.`,
      ...(params.reason ? [`Motivo indicado: ${params.reason}`] : []),
    ];
  }

  const textBody = [...bodyLines, '', 'Equipo MYBARBER'].join('\n');
  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #121316; background: #ffffff; border: 1px solid #E6E5E1; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #121316;">${escapeHtml(heading)}</h2>
      ${bodyLines
        .map(
          (line) =>
            `<p style="margin: 0 0 10px; font-size: 14px; line-height: 1.5; color: #525866;">${escapeHtml(line)}</p>`
        )
        .join('')}
      <p style="margin: 18px 0 0; font-size: 12px; color: #8A8F99;">MYBARBER · ${escapeHtml(activeDomain)}</p>
    </div>
  `.trim();

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.encryption === 'ssl' || cfg.port === 465,
      requireTLS: cfg.encryption === 'tls',
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: cfg.username ? { user: cfg.username, pass } : undefined,
    });
    await transporter.sendMail({
      from: `"${cfg.from_name || 'MYBARBER'}" <${cfg.from_address || cfg.username || `no-reply@${activeDomain}`}>`,
      to: params.toEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return { sent: true, error: '' };
  } catch (err) {
    return { sent: false, error: (err as Error).message || 'No se pudo enviar el correo SMTP.' };
  }
}

async function trySendOtpEmail(params: {
  toEmail: string;
  code: string;
  purpose: 'register' | 'password_reset';
  fullName?: string;
}): Promise<{ sent: boolean; smtpConfigured: boolean; error: string }> {
  const cfg = db.prepare('SELECT * FROM smtp_settings WHERE id = 1').get() as
    | {
        host: string;
        port: number;
        username: string;
        encrypted_password: string;
        encryption: string;
        from_address: string;
        from_name: string;
      }
    | undefined;

  if (!cfg || !cfg.host) {
    return {
      sent: false,
      smtpConfigured: false,
      error: 'El servicio de correo SMTP aún no está configurado en el servidor.',
    };
  }
  const pass = decryptSecret(cfg.encrypted_password);
  if (cfg.username && cfg.encrypted_password && !pass) {
    return {
      sent: false,
      smtpConfigured: true,
      error: 'La contraseña SMTP guardada no pudo descifrarse.',
    };
  }

  const runtimeCfg = getPlatformConfig();
  const activeDomain = runtimeCfg.server_domain || SERVER_DOMAIN;
  const greetingName = (params.fullName || '').trim() || 'usuario';
  const isRegister = params.purpose === 'register';
  const subject = isRegister
    ? `Tu código de verificación MYBARBER: ${params.code}`
    : `Código para restablecer tu contraseña en MYBARBER: ${params.code}`;
  const heading = isRegister ? 'Confirma tu correo electrónico' : 'Restablecer contraseña';
  const intro = isRegister
    ? `Hola ${greetingName}, introduce este código de 6 dígitos en MYBARBER (${activeDomain}) para confirmar tu correo y completar tu registro:`
    : `Hola ${greetingName}, recibimos una solicitud para restablecer tu contraseña en MYBARBER (${activeDomain}). Introduce este código de 6 dígitos:`;

  const textBody = [
    intro,
    '',
    `Código de verificación: ${params.code}`,
    '',
    'Este código caduca en 15 minutos. Si no realizaste esta solicitud, ignora este mensaje.',
    '',
    'Equipo MYBARBER',
  ].join('\n');

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #121316; background: #ffffff; border: 1px solid #E6E5E1; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #121316;">${escapeHtml(heading)}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #525866;">${escapeHtml(intro)}</p>
      <div style="margin: 18px 0; padding: 16px; background: #FAF7F2; border: 1px solid #E8DFD1; border-radius: 10px; text-align: center;">
        <span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 28px; font-weight: 700; letter-spacing: 8px; color: #121316;">
          ${escapeHtml(params.code)}
        </span>
      </div>
      <p style="margin: 0 0 8px; font-size: 12px; color: #525866;">
        Este código es válido durante <strong>15 minutos</strong> y tiene un máximo de 5 intentos.
      </p>
      <p style="margin: 14px 0 0; font-size: 11px; color: #8A8F99;">
        Si no solicitaste este código, puedes ignorar este correo de forma segura. · ${escapeHtml(activeDomain)}
      </p>
    </div>
  `.trim();

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.encryption === 'ssl' || cfg.port === 465,
      requireTLS: cfg.encryption === 'tls',
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: cfg.username ? { user: cfg.username, pass } : undefined,
    });
    await transporter.sendMail({
      from: `"${cfg.from_name || 'MYBARBER'}" <${cfg.from_address || cfg.username || `no-reply@${activeDomain}`}>`,
      to: params.toEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return { sent: true, smtpConfigured: true, error: '' };
  } catch (err) {
    return {
      sent: false,
      smtpConfigured: true,
      error: (err as Error).message || 'No se pudo enviar el correo SMTP.',
    };
  }
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Sesión requerida o token inválido.' });
    return;
  }
  const user = db.prepare('SELECT id, is_active, approval_status FROM users WHERE id = ?').get(session.uid) as
    | { id: string; is_active: number; approval_status?: string }
    | undefined;
  if (!user) {
    res.status(403).json({ error: 'Cuenta desactivada.' });
    return;
  }
  if (user.approval_status === 'pending') {
    res.status(403).json({ error: 'Tu solicitud está pendiente de aprobación por el administrador.' });
    return;
  }
  if (user.approval_status === 'rejected') {
    res.status(403).json({ error: 'Tu solicitud ha sido rechazada por el administrador.' });
    return;
  }
  if (!user.is_active) {
    res.status(403).json({ error: 'Cuenta desactivada.' });
    return;
  }
  req.session = session;
  next();
}

function requireRoles(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.session || !roles.includes(req.session.role)) {
      res.status(403).json({ error: 'No tienes permisos para acceder a este módulo.' });
      return;
    }
    next();
  };
}

function recalculateRatings(professionalId: string, barbershopId: string | null) {
  const proStats = db
    .prepare(
      `SELECT COUNT(*) as cnt, COALESCE(AVG(overall_rating), 0) as avg_r
       FROM reviews WHERE professional_id = ? AND moderation_status = 'approved'`
    )
    .get(professionalId) as { cnt: number; avg_r: number };
  db.prepare(`UPDATE professionals SET rating_avg = ?, rating_count = ? WHERE id = ?`).run(
    Math.round(proStats.avg_r * 100) / 100,
    proStats.cnt,
    professionalId
  );

  if (barbershopId) {
    const shopStats = db
      .prepare(
        `SELECT COUNT(*) as cnt, COALESCE(AVG(overall_rating), 0) as avg_r
         FROM reviews WHERE barbershop_id = ? AND moderation_status = 'approved'`
      )
      .get(barbershopId) as { cnt: number; avg_r: number };
    db.prepare(`UPDATE barbershops SET rating_avg = ?, rating_count = ? WHERE id = ?`).run(
      Math.round(shopStats.avg_r * 100) / 100,
      shopStats.cnt,
      barbershopId
    );
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function timingSafePasscodeMatch(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function createApiRouter() {
  const router = express.Router();
  repairMisplacedDefaultCoords();

  // ---------------- HEALTH & OPENAPI ----------------
  router.get('/health', (_req, res) => {
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const bookingCount = (db.prepare('SELECT COUNT(*) as c FROM bookings').get() as { c: number }).c;
    const runtimeCfg = getPlatformConfig();
    res.json({
      status: 'ok',
      service: 'MYBARBER API v1',
      domain: runtimeCfg.server_domain || SERVER_DOMAIN,
      uptimeSeconds: Math.round(process.uptime()),
      database: 'connected',
      stats: { users: userCount, bookings: bookingCount },
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/openapi.json', (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  router.post('/system/maintenance', (_req, res) => {
    const expired = expireStaleBookingLocks();
    res.json({ ok: true, expiredPendingLocks: expired });
  });

  router.get('/legal/info', (_req, res) => {
    const cfg = getPlatformConfig();
    const activeDomain = cfg.server_domain || SERVER_DOMAIN;
    res.json({
      domain: activeDomain,
      appUrl: cfg.app_url || PUBLIC_BASE_URL,
      controllerName: cfg.legal_controller_name || 'MYBARBER',
      taxId: cfg.legal_tax_id || '',
      address: cfg.legal_address || 'España',
      dpoEmail: cfg.legal_dpo_email || `privacidad@${activeDomain}`,
      retentionMonths: Number(cfg.legal_retention_months || 36),
      privacyVersion: cfg.privacy_policy_version || CURRENT_PRIVACY_VERSION,
      termsVersion: CURRENT_TERMS_VERSION,
      cookieVersion: CURRENT_COOKIE_VERSION,
      supervisoryAuthority: 'Agencia Española de Protección de Datos (AEPD — www.aepd.es)',
    });
  });

  // ---------------- AUTHENTICATION & SUPERADMIN BOOTSTRAP ----------------
  router.get('/auth/bootstrap-status', (_req, res) => {
    const existing = db
      .prepare(`SELECT id, email FROM users WHERE role = 'superadmin' LIMIT 1`)
      .get() as { id: string; email: string } | undefined;
    res.json({
      superadminClaimed: Boolean(existing),
      hasEnvPasscode: Boolean(process.env.SUPERADMIN_PASSCODE),
    });
  });

  router.post('/auth/claim-superadmin', (req, res) => {
    if (process.env.SUPERADMIN_PASSCODE) {
      res.status(403).json({ error: 'SUPERADMIN_PASSCODE está configurado en el servidor. Inicia sesión directamente.' });
      return;
    }
    const existing = db.prepare(`SELECT id FROM users WHERE role = 'superadmin' LIMIT 1`).get();
    if (existing) {
      res.status(409).json({ error: 'El superadministrador ya ha sido reclamado.' });
      return;
    }
    const { email, password, fullName } = req.body as {
      email?: string;
      password?: string;
      fullName?: string;
    };
    if (!email || !EMAIL_REGEX.test(email.trim()) || !password || password.length < 6 || !fullName || !fullName.trim()) {
      res.status(400).json({ error: 'Indica nombre completo, email válido y contraseña de al menos 6 caracteres.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const id = `usr_super_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    try {
      db.prepare(
        `INSERT INTO users (id, email, password_hash, full_name, role, gdpr_consent_at, terms_accepted_at, privacy_policy_version, gdpr_consent_ip, created_at)
         VALUES (?, ?, ?, ?, 'superadmin', ?, ?, ?, ?, ?)`
      ).run(id, cleanEmail, hashPassword(password), fullName.trim(), now, now, CURRENT_PRIVACY_VERSION, req.ip || '', now);
    } catch {
      res.status(409).json({ error: 'Ese correo electrónico ya está en uso.' });
      return;
    }
    recordGdprConsent({
      userId: id,
      email: cleanEmail,
      consentType: 'privacy_terms',
      granted: true,
      policyVersion: CURRENT_PRIVACY_VERSION,
      ipAddress: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });
    logAudit(id, 'claim_superadmin', 'user', id, 'Primer arranque de plataforma');
    const token = signSessionToken({ uid: id, role: 'superadmin', email: cleanEmail });
    res.status(201).json({
      token,
      user: {
        id,
        email: cleanEmail,
        fullName: fullName.trim(),
        role: 'superadmin',
        loyaltyPoints: 0,
        gdprConsentAt: now,
        privacyPolicyVersion: CURRENT_PRIVACY_VERSION,
        currentPrivacyVersion: CURRENT_PRIVACY_VERSION,
        marketingConsent: false,
      },
    });
  });

  router.get('/auth/invitation/:token', (req, res) => {
    if (!checkAuthRateLimit(`inv_lookup:${req.ip}`, 30, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Demasiadas consultas de invitación. Espera unos minutos.' });
      return;
    }
    const token = String(req.params.token || '').trim();
    if (!/^[A-Za-z0-9_-]{12,128}$/.test(token)) {
      res.status(400).json({ error: 'Código de invitación no válido.' });
      return;
    }
    const inv = db
      .prepare('SELECT id, email, role, custom_message, status, expires_at FROM platform_invitations WHERE token = ?')
      .get(token) as
      | { id: string; email: string; role: string; custom_message: string; status: string; expires_at: string }
      | undefined;
    if (!inv) {
      res.status(404).json({ error: 'Invitación no encontrada.' });
      return;
    }
    if (inv.status === 'revoked') {
      res.status(410).json({ error: 'Esta invitación ha sido revocada por el administrador.' });
      return;
    }
    if (inv.status === 'accepted') {
      res.status(409).json({ error: 'Esta invitación ya ha sido utilizada.' });
      return;
    }
    if (inv.status === 'expired' || inv.expires_at <= new Date().toISOString()) {
      db.prepare(`UPDATE platform_invitations SET status = 'expired' WHERE id = ? AND status = 'pending'`).run(inv.id);
      res.status(410).json({ error: 'Esta invitación ha caducado.' });
      return;
    }
    res.json({
      valid: true,
      email: inv.email,
      role: inv.role,
      customMessage: inv.custom_message || '',
      expiresAt: inv.expires_at,
    });
  });

  router.post('/auth/register', async (req, res) => {
    if (!checkAuthRateLimit(`reg:${req.ip}`, 20, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Demasiados intentos de registro. Espera unos minutos.' });
      return;
    }

    const {
      email,
      password,
      fullName,
      phone,
      role,
      shopName,
      city,
      addressLine,
      postalCode,
      specialties,
      inviteToken,
      acceptPrivacy,
      marketingConsent,
    } = req.body as {
      email?: string;
      password?: string;
      fullName?: string;
      phone?: string;
      role?: string;
      shopName?: string;
      city?: string;
      addressLine?: string;
      postalCode?: string;
      specialties?: string[];
      inviteToken?: string;
      acceptPrivacy?: boolean;
      marketingConsent?: boolean;
    };

    if (acceptPrivacy !== true) {
      res.status(400).json({
        error: 'Debes aceptar la Política de Privacidad, los Términos de Uso y el tratamiento de datos (RGPD) para registrarte.',
      });
      return;
    }

    const allowedRoles = ['client', 'barbershop_admin', 'independent_pro'];
    let targetRole = allowedRoles.includes(role || '') ? (role as string) : 'client';
    let cleanEmail = (email || '').trim().toLowerCase();
    let validInviteToken = '';

    if (inviteToken && inviteToken.trim()) {
      const tok = inviteToken.trim();
      const inv = db
        .prepare('SELECT id, email, role, status, expires_at FROM platform_invitations WHERE token = ?')
        .get(tok) as
        | { id: string; email: string; role: string; status: string; expires_at: string }
        | undefined;
      if (!inv || inv.status !== 'pending' || inv.expires_at <= new Date().toISOString()) {
        res.status(400).json({ error: 'La invitación proporcionada no es válida o ha caducado.' });
        return;
      }
      cleanEmail = inv.email.toLowerCase();
      targetRole = allowedRoles.includes(inv.role) ? inv.role : 'client';
      validInviteToken = tok;
    }

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || !password || password.length < 6 || !fullName || !fullName.trim()) {
      res.status(400).json({ error: 'Completa nombre, email válido y contraseña (mínimo 6 caracteres).' });
      return;
    }

    const cleanPhone = (phone || '').trim();
    const isBusinessRole = targetRole === 'barbershop_admin' || targetRole === 'independent_pro';
    if (isBusinessRole && cleanPhone.replace(/[^0-9]/g, '').length < 6) {
      res.status(400).json({ error: 'El teléfono de contacto es obligatorio para barberías y peluqueros a domicilio.' });
      return;
    }

    const dup = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (dup) {
      res.status(409).json({ error: 'Ya existe una cuenta con ese correo electrónico.' });
      return;
    }

    const nowIso = new Date().toISOString();
    db.prepare('DELETE FROM pending_registrations WHERE expires_at <= ?').run(nowIso);

    const pendingId = `preg_${crypto.randomUUID()}`;
    const emailCode = generateSixDigitCode();
    const emailCodeHash = hashEmailOtpCode(pendingId, emailCode);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const activePrivacyVersion = getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION;
    const marketingFlag = marketingConsent === true ? 1 : 0;

    db.prepare(
      `INSERT INTO pending_registrations (
        id, email, password_hash, full_name, phone, role, shop_name, city, address_line, postal_code, specialties_json, secret_encrypted, email_code_hash, email_code_attempts, invite_token, gdpr_accepted, marketing_consent, privacy_version, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 0, ?, 1, ?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        id = excluded.id,
        password_hash = excluded.password_hash,
        full_name = excluded.full_name,
        phone = excluded.phone,
        role = excluded.role,
        shop_name = excluded.shop_name,
        city = excluded.city,
        address_line = excluded.address_line,
        postal_code = excluded.postal_code,
        specialties_json = excluded.specialties_json,
        secret_encrypted = '',
        email_code_hash = excluded.email_code_hash,
        email_code_attempts = 0,
        invite_token = excluded.invite_token,
        gdpr_accepted = excluded.gdpr_accepted,
        marketing_consent = excluded.marketing_consent,
        privacy_version = excluded.privacy_version,
        expires_at = excluded.expires_at,
        created_at = excluded.created_at`
    ).run(
      pendingId,
      cleanEmail,
      hashPassword(password),
      fullName.trim(),
      cleanPhone,
      targetRole,
      (shopName || '').trim(),
      (city || 'Madrid').trim(),
      (addressLine || '').trim(),
      (postalCode || '28001').trim(),
      JSON.stringify(specialties && specialties.length ? specialties : ['Degradados', 'Barba']),
      emailCodeHash,
      validInviteToken,
      marketingFlag,
      activePrivacyVersion,
      expiresAt,
      nowIso
    );

    const mailResult = await trySendOtpEmail({
      toEmail: cleanEmail,
      code: emailCode,
      purpose: 'register',
      fullName: fullName.trim(),
    });
    if (!mailResult.sent) {
      db.prepare('DELETE FROM pending_registrations WHERE id = ?').run(pendingId);
      res.status(mailResult.smtpConfigured ? 502 : 503).json({
        error: mailResult.smtpConfigured
          ? `No se pudo enviar el código de verificación a ${cleanEmail}: ${mailResult.error}`
          : 'El servicio de correo SMTP aún no está configurado en la plataforma. Configúralo en Superadmin para enviar códigos de verificación.',
      });
      return;
    }

    const regTicket = signRegEmailTicket(pendingId);
    res.json({
      emailVerificationRequired: true,
      regTicket,
      email: cleanEmail,
      expiresInMinutes: 15,
    });
  });

  router.post('/auth/register/resend-code', async (req, res) => {
    if (!checkAuthRateLimit(`reg_resend:${req.ip}`, 5, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Has solicitado demasiados reenvíos. Espera unos minutos.' });
      return;
    }

    const { regTicket } = req.body as { regTicket?: string };
    const verifiedTicket = regTicket ? verifyRegEmailTicket(regTicket.trim()) : null;
    if (!verifiedTicket) {
      res.status(401).json({ error: 'La sesión de registro ha expirado. Vuelve a enviar tus datos.' });
      return;
    }

    const pending = db
      .prepare('SELECT id, email, full_name, expires_at FROM pending_registrations WHERE id = ?')
      .get(verifiedTicket.pendingId) as
      | { id: string; email: string; full_name: string; expires_at: string }
      | undefined;

    if (!pending || pending.expires_at <= new Date().toISOString()) {
      res.status(401).json({ error: 'El registro pendiente ha expirado. Inicia el registro de nuevo.' });
      return;
    }

    const newCode = generateSixDigitCode();
    const newHash = hashEmailOtpCode(pending.id, newCode);
    const nextExpires = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const mailResult = await trySendOtpEmail({
      toEmail: pending.email,
      code: newCode,
      purpose: 'register',
      fullName: pending.full_name,
    });
    if (!mailResult.sent) {
      res.status(mailResult.smtpConfigured ? 502 : 503).json({
        error: mailResult.smtpConfigured
          ? `No se pudo reenviar el código: ${mailResult.error}`
          : 'El servicio de correo SMTP no está configurado.',
      });
      return;
    }

    db.prepare(
      'UPDATE pending_registrations SET email_code_hash = ?, email_code_attempts = 0, expires_at = ? WHERE id = ?'
    ).run(newHash, nextExpires, pending.id);

    res.json({ ok: true, email: pending.email });
  });

  router.post('/auth/register/verify-email', async (req, res) => {
    if (!checkAuthRateLimit(`reg_email:${req.ip}`, 15, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Demasiados intentos de verificación. Espera unos minutos.' });
      return;
    }

    const { regTicket, code } = req.body as { regTicket?: string; code?: string };
    if (!regTicket || !code || !code.trim()) {
      res.status(400).json({ error: 'Introduce el código de verificación de 6 dígitos enviado a tu correo.' });
      return;
    }

    const verifiedTicket = verifyRegEmailTicket(regTicket.trim());
    if (!verifiedTicket) {
      res.status(401).json({ error: 'La sesión de registro ha expirado. Vuelve a enviar tus datos.' });
      return;
    }

    const pending = db
      .prepare('SELECT * FROM pending_registrations WHERE id = ?')
      .get(verifiedTicket.pendingId) as
      | {
          id: string;
          email: string;
          password_hash: string;
          full_name: string;
          phone: string;
          role: string;
          shop_name: string;
          city: string;
          address_line: string;
          postal_code: string;
          specialties_json: string;
          email_code_hash: string;
          email_code_attempts: number;
          invite_token?: string;
          gdpr_accepted?: number;
          marketing_consent?: number;
          privacy_version?: string;
          expires_at: string;
        }
      | undefined;

    if (!pending || pending.expires_at <= new Date().toISOString()) {
      res.status(401).json({ error: 'El registro pendiente ha expirado. Inicia el registro de nuevo.' });
      return;
    }

    if ((pending.email_code_attempts || 0) >= 5) {
      db.prepare('DELETE FROM pending_registrations WHERE id = ?').run(pending.id);
      res.status(401).json({ error: 'Has superado el máximo de intentos. Inicia el registro de nuevo.' });
      return;
    }

    if (!verifyEmailOtpCode(pending.id, code.trim(), pending.email_code_hash)) {
      const nextAttempts = (pending.email_code_attempts || 0) + 1;
      if (nextAttempts >= 5) {
        db.prepare('DELETE FROM pending_registrations WHERE id = ?').run(pending.id);
        res.status(401).json({ error: 'Código incorrecto. Se agotaron los intentos, vuelve a registrarte.' });
        return;
      }
      db.prepare('UPDATE pending_registrations SET email_code_attempts = ? WHERE id = ?').run(nextAttempts, pending.id);
      res.status(401).json({ error: 'El código de 6 dígitos es incorrecto. Revisa tu bandeja de entrada.' });
      return;
    }

    const dup = db.prepare('SELECT id FROM users WHERE email = ?').get(pending.email);
    if (dup) {
      db.prepare('DELETE FROM pending_registrations WHERE id = ?').run(pending.id);
      res.status(409).json({ error: 'Ya existe una cuenta con ese correo electrónico.' });
      return;
    }

    const userId = `usr_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const requiresApproval = pending.role === 'barbershop_admin' || pending.role === 'independent_pro';
    const approvalStatus = requiresApproval ? 'pending' : 'approved';
    const isActiveVal = requiresApproval ? 0 : 1;
    const policyVer = pending.privacy_version || CURRENT_PRIVACY_VERSION;
    const marketingOptIn = Boolean(pending.marketing_consent);
    let createdShopName = '';

    // Geocode outside SQLite transaction so async HTTP never locks the DB
    let resolvedLat = 40.4168;
    let resolvedLng = -3.7038;
    if (pending.role === 'barbershop_admin' || pending.role === 'independent_pro') {
      const geo = await geocodeAddressWithFallback({
        addressLine: pending.role === 'barbershop_admin' ? pending.address_line : undefined,
        city: pending.city || 'Madrid',
        postalCode: pending.role === 'barbershop_admin' ? pending.postal_code : undefined,
      });
      resolvedLat = geo.lat;
      resolvedLng = geo.lng;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare(
        `INSERT INTO users (
           id, email, password_hash, full_name, phone, role, is_active, approval_status, default_city,
           gdpr_consent_at, terms_accepted_at, privacy_policy_version, marketing_consent, marketing_consent_at, gdpr_consent_ip, created_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        userId,
        pending.email,
        pending.password_hash,
        pending.full_name,
        pending.phone || '',
        pending.role,
        isActiveVal,
        approvalStatus,
        pending.city || 'Madrid',
        now,
        now,
        policyVer,
        marketingOptIn ? 1 : 0,
        marketingOptIn ? now : null,
        (req.ip || '').slice(0, 64),
        now
      );

      recordGdprConsent({
        userId,
        email: pending.email,
        consentType: 'privacy_terms',
        granted: true,
        policyVersion: policyVer,
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
      });
      recordGdprConsent({
        userId,
        email: pending.email,
        consentType: 'marketing',
        granted: marketingOptIn,
        policyVersion: policyVer,
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
      });

      if (pending.role === 'barbershop_admin') {
        const sName = (pending.shop_name || `${pending.full_name} Barbería`).trim();
        createdShopName = sName;
        const slug =
          sName
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') +
          '-' +
          crypto.randomBytes(2).toString('hex');
        const shopId = `shop_${crypto.randomUUID()}`;
        const branchId = `br_${crypto.randomUUID()}`;
        db.prepare(
          `INSERT INTO barbershops (id, owner_user_id, slug, name, description, phone, email, plan_code, subscription_status, accepted_payment_methods_json, approval_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'free', 'active', '["cash","card","bizum"]', ?, ?)`
        ).run(
          shopId,
          userId,
          slug,
          sName,
          'Barbería registrada en MYBARBER con pago presencial en el establecimiento.',
          pending.phone || '',
          pending.email,
          approvalStatus,
          now
        );
        const hours = JSON.stringify({
          mon: '09:30-20:30', tue: '09:30-20:30', wed: '09:30-20:30',
          thu: '09:30-20:30', fri: '09:30-20:30', sat: '10:00-19:00', sun: 'closed',
        });
        db.prepare(
          `INSERT INTO branches (id, barbershop_id, name, address_line, city, postal_code, latitude, longitude, phone, opening_hours_json, is_primary)
           VALUES (?, ?, 'Sede Principal', ?, ?, ?, ?, ?, ?, ?, 1)`
        ).run(
          branchId,
          shopId,
          pending.address_line || 'Calle Principal, 1',
          pending.city || 'Madrid',
          pending.postal_code || '28001',
          resolvedLat,
          resolvedLng,
          pending.phone || '',
          hours
        );
      } else if (pending.role === 'independent_pro') {
        const proId = `pro_${crypto.randomUUID()}`;
        const slug =
          pending.full_name
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') +
          '-' +
          crypto.randomBytes(2).toString('hex');
        db.prepare(
          `INSERT INTO professionals (id, user_id, slug, display_name, bio, specialties_json, languages_json, work_mode, is_independent, is_verified, home_service_enabled, home_base_city, home_base_lat, home_base_lng, accepted_payment_methods_json, approval_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, '["Español"]', 'home', 1, 0, 1, ?, ?, ?, '["cash","card","bizum"]', ?, ?)`
        ).run(
          proId,
          userId,
          slug,
          pending.full_name,
          'Profesional independiente de peluquería y barbería a domicilio.',
          pending.specialties_json || '["Degradados","Barba"]',
          pending.city || 'Madrid',
          resolvedLat,
          resolvedLng,
          approvalStatus,
          now
        );
        for (let d = 1; d <= 6; d++) {
          db.prepare(
            `INSERT INTO schedules (id, professional_id, weekday, start_time, end_time, break_start, break_end)
             VALUES (?, ?, ?, '10:00', '20:00', '14:00', '15:00')`
          ).run(`sch_${crypto.randomUUID()}`, proId, d);
        }
      }

      db.prepare('DELETE FROM pending_registrations WHERE id = ?').run(pending.id);
      if (pending.invite_token) {
        db.prepare(
          `UPDATE platform_invitations SET status = 'accepted', accepted_at = ?, accepted_user_id = ? WHERE token = ? AND status = 'pending'`
        ).run(now, userId, pending.invite_token);
      } else {
        db.prepare(
          `UPDATE platform_invitations SET status = 'accepted', accepted_at = ?, accepted_user_id = ? WHERE email = ? AND status = 'pending'`
        ).run(now, userId, pending.email);
      }

      if (requiresApproval) {
        notifyUser(
          userId,
          'approval_pending',
          'Solicitud pendiente de aprobación',
          'Hemos recibido tu registro. El administrador revisará tu solicitud y recibirás un correo cuando sea aprobada.'
        );
        const admins = db.prepare(`SELECT id FROM users WHERE role = 'superadmin'`).all() as Array<{ id: string }>;
        for (const adm of admins) {
          notifyUser(
            adm.id,
            'new_approval_request',
            `Nueva solicitud: ${createdShopName || pending.full_name}`,
            `${pending.full_name} (${pending.role === 'barbershop_admin' ? 'Barbería' : 'Peluquero a domicilio'}) · Tel: ${pending.phone}`
          );
        }
        logAudit(userId, 'register_pending_approval', 'user', userId, null, {
          role: pending.role,
          phone: pending.phone,
          invited: Boolean(pending.invite_token),
        });
      } else {
        notifyUser(userId, 'welcome', 'Bienvenido a MYBARBER', `Tu cuenta ha sido verificada por correo en ${SERVER_DOMAIN}.`);
        logAudit(userId, 'register_email_verified', 'user', userId, null, { role: pending.role, invited: Boolean(pending.invite_token) });
      }
      db.exec('COMMIT');
    } catch {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'No se pudo completar el registro.' });
      return;
    }

    if (requiresApproval) {
      const mailResult = await trySendApprovalStatusEmail({
        toEmail: pending.email,
        fullName: pending.full_name,
        role: pending.role,
        status: 'pending',
        shopName: createdShopName || undefined,
      });
      res.status(201).json({
        pendingApproval: true,
        emailSent: mailResult.sent,
        emailError: mailResult.error,
        user: {
          id: userId,
          email: pending.email,
          fullName: pending.full_name,
          phone: pending.phone,
          role: pending.role,
          loyaltyPoints: 0,
          mfaEnabled: false,
          approvalStatus: 'pending',
          gdprConsentAt: now,
          privacyPolicyVersion: policyVer,
          currentPrivacyVersion: getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION,
          marketingConsent: marketingOptIn,
        },
      });
      return;
    }

    const token = signSessionToken({ uid: userId, role: pending.role, email: pending.email });
    res.status(201).json({
      token,
      user: {
        id: userId,
        email: pending.email,
        fullName: pending.full_name,
        phone: pending.phone,
        role: pending.role,
        loyaltyPoints: 0,
        mfaEnabled: false,
        approvalStatus: 'approved',
        gdprConsentAt: now,
        privacyPolicyVersion: policyVer,
        currentPrivacyVersion: getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION,
        marketingConsent: marketingOptIn,
      },
    });
  });

  router.post('/auth/forgot-password/request', async (req, res) => {
    const { email } = req.body as { email?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      res.status(400).json({ error: 'Introduce un correo electrónico válido.' });
      return;
    }
    if (!checkAuthRateLimit(`forgot_req:${req.ip}:${cleanEmail}`, 5, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Demasiadas solicitudes de recuperación. Espera 15 minutos.' });
      return;
    }

    const smtpCfg = db.prepare('SELECT host FROM smtp_settings WHERE id = 1').get() as { host?: string } | undefined;
    if (!smtpCfg || !smtpCfg.host) {
      res.status(503).json({
        error: 'El servicio de correo SMTP aún no está configurado en la plataforma. Configúralo en Superadmin para enviar códigos.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    db.prepare('DELETE FROM email_verification_codes WHERE expires_at <= ?').run(nowIso);

    const user = db
      .prepare('SELECT id, email, full_name, is_active, approval_status FROM users WHERE email = ?')
      .get(cleanEmail) as
      | { id: string; email: string; full_name: string; is_active: number; approval_status?: string }
      | undefined;

    if (user && user.is_active && user.approval_status !== 'pending' && user.approval_status !== 'rejected') {
      const codeId = `evc_${crypto.randomUUID()}`;
      const code = generateSixDigitCode();
      const codeHash = hashEmailOtpCode(codeId, code);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      db.prepare(
        `UPDATE email_verification_codes
         SET consumed_at = ?
         WHERE email = ? AND purpose = 'password_reset' AND consumed_at IS NULL`
      ).run(nowIso, cleanEmail);

      db.prepare(
        `INSERT INTO email_verification_codes (id, user_id, email, purpose, code_hash, attempts, expires_at, created_at)
         VALUES (?, ?, ?, 'password_reset', ?, 0, ?, ?)`
      ).run(codeId, user.id, cleanEmail, codeHash, expiresAt, nowIso);

      const mailRes = await trySendOtpEmail({
        toEmail: cleanEmail,
        code,
        purpose: 'password_reset',
        fullName: user.full_name,
      });
      if (!mailRes.sent) {
        db.prepare('DELETE FROM email_verification_codes WHERE id = ?').run(codeId);
        res.status(502).json({
          error: `No se pudo enviar el código de recuperación: ${mailRes.error}`,
        });
        return;
      }
      logAudit(user.id, 'password_reset_email_sent', 'user', user.id, 'Código enviado por correo');
    }

    res.json({
      ok: true,
      message: 'Si existe una cuenta activa con ese correo, hemos enviado un código de 6 dígitos (válido durante 15 minutos).',
    });
  });

  router.post('/auth/forgot-password/confirm', (req, res) => {
    const { email, code, newPassword } = req.body as { email?: string; code?: string; newPassword?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!checkAuthRateLimit(`forgot_confirm:${req.ip}:${cleanEmail}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Demasiados intentos de verificación. Espera 15 minutos.' });
      return;
    }

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || !code || !code.trim() || !newPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Indica tu correo, el código de 6 dígitos recibido y una nueva contraseña (mínimo 6 caracteres).' });
      return;
    }

    const user = db
      .prepare('SELECT id, email, is_active, approval_status FROM users WHERE email = ?')
      .get(cleanEmail) as { id: string; email: string; is_active: number; approval_status?: string } | undefined;

    if (!user || !user.is_active || user.approval_status === 'pending' || user.approval_status === 'rejected') {
      res.status(401).json({ error: 'Código incorrecto o caducado.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const row = db
      .prepare(
        `SELECT id, code_hash, attempts, expires_at
         FROM email_verification_codes
         WHERE email = ? AND user_id = ? AND purpose = 'password_reset' AND consumed_at IS NULL AND expires_at > ?
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(cleanEmail, user.id, nowIso) as
      | { id: string; code_hash: string; attempts: number; expires_at: string }
      | undefined;

    if (!row || row.attempts >= 5) {
      res.status(401).json({ error: 'Código incorrecto o caducado. Solicita uno nuevo.' });
      return;
    }

    if (!verifyEmailOtpCode(row.id, code.trim(), row.code_hash)) {
      const nextAttempts = row.attempts + 1;
      if (nextAttempts >= 5) {
        db.prepare('UPDATE email_verification_codes SET attempts = ?, consumed_at = ? WHERE id = ?').run(nextAttempts, nowIso, row.id);
        res.status(401).json({ error: 'Código incorrecto. Has superado los intentos permitidos; solicita un código nuevo.' });
        return;
      }
      db.prepare('UPDATE email_verification_codes SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);
      res.status(401).json({ error: 'El código de 6 dígitos es incorrecto o ha caducado.' });
      return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE email_verification_codes SET consumed_at = ? WHERE id = ?').run(nowIso, row.id);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
      notifyUser(
        user.id,
        'security_alert',
        'Contraseña restablecida por correo',
        'Tu contraseña ha sido actualizada tras verificar el código enviado a tu correo electrónico.'
      );
      logAudit(user.id, 'password_reset_email_code', 'user', user.id, 'Contraseña restablecida mediante código al correo');
      db.exec('COMMIT');
    } catch {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'No se pudo actualizar la contraseña.' });
      return;
    }

    res.json({
      ok: true,
      message: 'Contraseña restablecida correctamente. Ya puedes iniciar sesión con tu nueva contraseña.',
    });
  });

  router.post('/auth/forgot-password/mfa-reset', (req, res) => {
    const { email, code, newPassword } = req.body as { email?: string; code?: string; newPassword?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!checkAuthRateLimit(`forgot_mfa:${req.ip}:${cleanEmail}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Demasiados intentos de recuperación. Espera 15 minutos.' });
      return;
    }

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || !code || !code.trim() || !newPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Indica tu correo, el código MFA o de recuperación y una nueva contraseña (mínimo 6 caracteres).' });
      return;
    }

    const user = db
      .prepare('SELECT id, email, is_active, approval_status FROM users WHERE email = ?')
      .get(cleanEmail) as { id: string; email: string; is_active: number; approval_status?: string } | undefined;

    if (!user || user.approval_status === 'pending' || user.approval_status === 'rejected' || !user.is_active) {
      res.status(401).json({ error: 'No se pudo verificar la cuenta o el código MFA.' });
      return;
    }

    const mfa = db
      .prepare('SELECT enabled, secret_encrypted, recovery_codes_json FROM user_mfa WHERE user_id = ?')
      .get(user.id) as { enabled: number; secret_encrypted: string; recovery_codes_json: string } | undefined;

    if (!mfa || !mfa.enabled) {
      res.status(400).json({ error: 'Esta cuenta no tiene MFA activado. Usa la recuperación mediante código al correo.' });
      return;
    }

    const secret = decryptSecret(mfa.secret_encrypted);
    const cleanCode = code.trim();
    let ok = verifyTotpCode(secret, cleanCode, 1);
    let usedRecovery = false;

    if (!ok) {
      const inputHash = hashRecoveryCode(cleanCode);
      let hashes: string[] = [];
      try {
        hashes = JSON.parse(mfa.recovery_codes_json || '[]') as string[];
      } catch {
        hashes = [];
      }
      const matchIdx = hashes.findIndex((h) => h === inputHash);
      if (matchIdx !== -1) {
        ok = true;
        usedRecovery = true;
        const nextHashes = hashes.filter((_, idx) => idx !== matchIdx);
        db.prepare('UPDATE user_mfa SET recovery_codes_json = ?, updated_at = ? WHERE user_id = ?').run(
          JSON.stringify(nextHashes),
          new Date().toISOString(),
          user.id
        );
      }
    }

    if (!ok) {
      res.status(401).json({ error: 'Código MFA o código de recuperación incorrecto o caducado.' });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    notifyUser(
      user.id,
      'security_alert',
      'Contraseña restablecida mediante MFA',
      'Tu contraseña ha sido restablecida correctamente usando verificación en dos pasos.'
    );
    logAudit(
      user.id,
      usedRecovery ? 'password_reset_mfa_recovery' : 'password_reset_mfa',
      'user',
      user.id,
      'Restablecimiento de contraseña verificado con MFA'
    );

    res.json({
      ok: true,
      message: 'Contraseña restablecida correctamente mediante MFA. Ya puedes iniciar sesión.',
    });
  });

  router.post('/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Introduce correo y contraseña.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    let user = db
      .prepare(
        `SELECT id, email, password_hash, full_name, role, is_active, approval_status, loyalty_points, avatar_url,
                gdpr_consent_at, privacy_policy_version, marketing_consent
         FROM users WHERE email = ?`
      )
      .get(cleanEmail) as
      | {
          id: string;
          email: string;
          password_hash: string;
          full_name: string;
          role: string;
          is_active: number;
          approval_status?: string;
          loyalty_points: number;
          avatar_url: string | null;
          gdpr_consent_at?: string | null;
          privacy_policy_version?: string | null;
          marketing_consent?: number;
        }
      | undefined;

    const envPasscode = process.env.SUPERADMIN_PASSCODE;
    const matchesEnvSuperadmin = Boolean(envPasscode && timingSafePasscodeMatch(password, envPasscode));

    if (!user && matchesEnvSuperadmin) {
      const existingSuper = db.prepare(`SELECT id FROM users WHERE role = 'superadmin' LIMIT 1`).get();
      if (!existingSuper) {
        const id = `usr_super_${crypto.randomUUID()}`;
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO users (id, email, password_hash, full_name, role, gdpr_consent_at, terms_accepted_at, privacy_policy_version, created_at)
           VALUES (?, ?, ?, 'Superadministrador', 'superadmin', ?, ?, ?, ?)`
        ).run(id, cleanEmail, hashPassword(password), now, now, CURRENT_PRIVACY_VERSION, now);
        logAudit(id, 'bootstrap_superadmin_env', 'user', id, 'Acceso inicial mediante SUPERADMIN_PASSCODE');
        user = {
          id,
          email: cleanEmail,
          password_hash: '',
          full_name: 'Superadministrador',
          role: 'superadmin',
          is_active: 1,
          approval_status: 'approved',
          loyalty_points: 0,
          avatar_url: null,
          gdpr_consent_at: now,
          privacy_policy_version: CURRENT_PRIVACY_VERSION,
          marketing_consent: 0,
        };
      }
    }

    const passwordOk =
      user &&
      ((user.role === 'superadmin' && matchesEnvSuperadmin) ||
        (user.password_hash ? verifyPassword(password, user.password_hash) : false));

    if (!user || !passwordOk) {
      res.status(401).json({ error: 'Credenciales incorrectas.' });
      return;
    }
    if (user.approval_status === 'pending') {
      res.status(403).json({
        error: 'Tu solicitud está pendiente de aprobación por el administrador. Recibirás un correo en cuanto se active tu acceso.',
      });
      return;
    }
    if (user.approval_status === 'rejected') {
      res.status(403).json({ error: 'Tu solicitud ha sido rechazada por el administrador.' });
      return;
    }
    if (!user.is_active) {
      res.status(403).json({ error: 'Cuenta suspendida. Contacta con soporte.' });
      return;
    }
    const mfaRow = db
      .prepare('SELECT enabled FROM user_mfa WHERE user_id = ?')
      .get(user.id) as { enabled: number } | undefined;

    if (mfaRow?.enabled) {
      const mfaTicket = signMfaTicket(user.id);
      res.json({
        mfaRequired: true,
        mfaTicket,
        userHint: {
          email: user.email,
          fullName: user.full_name,
          role: user.role,
        },
      });
      return;
    }

    const token = signSessionToken({ uid: user.id, role: user.role, email: user.email });
    logAudit(user.id, 'login', 'user', user.id);
    const currentPrivacyVer = getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION;
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        loyaltyPoints: user.loyalty_points,
        avatarUrl: user.avatar_url,
        mfaEnabled: false,
        gdprConsentAt: user.gdpr_consent_at || null,
        privacyPolicyVersion: user.privacy_policy_version || '',
        currentPrivacyVersion: currentPrivacyVer,
        marketingConsent: Boolean(user.marketing_consent),
      },
    });
  });

  router.post('/auth/mfa/challenge', (req, res) => {
    if (!checkAuthRateLimit(`mfa_chal:${req.ip}`, 15, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Demasiados intentos de verificación MFA. Espera unos minutos.' });
      return;
    }
    const { mfaTicket, code } = req.body as { mfaTicket?: string; code?: string };
    if (!mfaTicket || !code || !code.trim()) {
      res.status(400).json({ error: 'Introduce el código de verificación MFA.' });
      return;
    }
    const verified = verifyMfaTicket(mfaTicket.trim());
    if (!verified) {
      res.status(401).json({ error: 'La sesión de verificación MFA ha expirado. Vuelve a iniciar sesión.' });
      return;
    }

    const user = db
      .prepare(
        `SELECT id, email, full_name, role, is_active, approval_status, loyalty_points, avatar_url,
                gdpr_consent_at, privacy_policy_version, marketing_consent
         FROM users WHERE id = ?`
      )
      .get(verified.uid) as
      | {
          id: string;
          email: string;
          full_name: string;
          role: string;
          is_active: number;
          approval_status?: string;
          loyalty_points: number;
          avatar_url: string | null;
          gdpr_consent_at?: string | null;
          privacy_policy_version?: string | null;
          marketing_consent?: number;
        }
      | undefined;
    if (!user) {
      res.status(403).json({ error: 'Cuenta suspendida o inexistente.' });
      return;
    }
    if (user.approval_status === 'pending') {
      res.status(403).json({ error: 'Tu solicitud está pendiente de aprobación por el administrador.' });
      return;
    }
    if (user.approval_status === 'rejected') {
      res.status(403).json({ error: 'Tu solicitud ha sido rechazada por el administrador.' });
      return;
    }
    if (!user.is_active) {
      res.status(403).json({ error: 'Cuenta suspendida o inexistente.' });
      return;
    }

    const mfa = db
      .prepare('SELECT enabled, secret_encrypted, recovery_codes_json FROM user_mfa WHERE user_id = ?')
      .get(user.id) as
      | { enabled: number; secret_encrypted: string; recovery_codes_json: string }
      | undefined;

    if (!mfa || !mfa.enabled) {
      res.status(400).json({ error: 'MFA no está activo en esta cuenta.' });
      return;
    }

    const secret = decryptSecret(mfa.secret_encrypted);
    const cleanCode = code.trim();
    let ok = verifyTotpCode(secret, cleanCode, 1);

    if (!ok) {
      // Allow single-use recovery code fallback
      const inputHash = hashRecoveryCode(cleanCode);
      let hashes: string[] = [];
      try {
        hashes = JSON.parse(mfa.recovery_codes_json || '[]') as string[];
      } catch {
        hashes = [];
      }
      const matchIdx = hashes.findIndex((h) => h === inputHash);
      if (matchIdx !== -1) {
        ok = true;
        const nextHashes = hashes.filter((_, idx) => idx !== matchIdx);
        db.prepare('UPDATE user_mfa SET recovery_codes_json = ?, updated_at = ? WHERE user_id = ?').run(
          JSON.stringify(nextHashes),
          new Date().toISOString(),
          user.id
        );
        logAudit(user.id, 'login_mfa_recovery_code', 'user', user.id, 'Código de recuperación consumido');
      }
    }

    if (!ok) {
      res.status(401).json({ error: 'Código MFA o de recuperación inválido.' });
      return;
    }

    const token = signSessionToken({ uid: user.id, role: user.role, email: user.email });
    logAudit(user.id, 'login_mfa', 'user', user.id);
    const currentPrivacyVer = getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION;
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        loyaltyPoints: user.loyalty_points,
        avatarUrl: user.avatar_url,
        mfaEnabled: true,
        gdprConsentAt: user.gdpr_consent_at || null,
        privacyPolicyVersion: user.privacy_policy_version || '',
        currentPrivacyVersion: currentPrivacyVer,
        marketingConsent: Boolean(user.marketing_consent),
      },
    });
  });

  router.get('/auth/mfa/status', requireAuth, (req: AuthRequest, res) => {
    const row = db
      .prepare('SELECT enabled, recovery_codes_json, verified_at, updated_at FROM user_mfa WHERE user_id = ?')
      .get(req.session!.uid) as
      | { enabled: number; recovery_codes_json: string; verified_at: string | null; updated_at: string }
      | undefined;
    let remainingRecoveryCodes = 0;
    if (row?.recovery_codes_json) {
      try {
        remainingRecoveryCodes = (JSON.parse(row.recovery_codes_json) as string[]).length;
      } catch {
        remainingRecoveryCodes = 0;
      }
    }
    res.json({
      enabled: Boolean(row?.enabled),
      verifiedAt: row?.verified_at || null,
      remainingRecoveryCodes,
    });
  });

  router.post('/auth/mfa/setup', requireAuth, async (req: AuthRequest, res) => {
    const existing = db
      .prepare('SELECT enabled FROM user_mfa WHERE user_id = ?')
      .get(req.session!.uid) as { enabled: number } | undefined;
    if (existing?.enabled) {
      res.status(409).json({ error: 'La autenticación MFA ya está activa. Desactívala primero si deseas reconfigurarla.' });
      return;
    }

    const user = db.prepare('SELECT email FROM users WHERE id = ?').get(req.session!.uid) as { email: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }

    const secret = generateBase32Secret(20);
    const otpauthUri = buildOtpAuthUri(user.email, secret, 'MYBARBER');
    const qrDataUrl = await generateQrDataUrl(otpauthUri);
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO user_mfa (user_id, enabled, secret_encrypted, recovery_codes_json, verified_at, updated_at)
       VALUES (?, 0, ?, '[]', NULL, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         enabled = 0,
         secret_encrypted = excluded.secret_encrypted,
         recovery_codes_json = '[]',
         verified_at = NULL,
         updated_at = excluded.updated_at`
    ).run(req.session!.uid, encryptSecret(secret), now);

    res.json({ qrDataUrl, manualSecret: secret, otpauthUri });
  });

  router.post('/auth/mfa/enable', requireAuth, (req: AuthRequest, res) => {
    const { code } = req.body as { code?: string };
    if (!code || !code.trim()) {
      res.status(400).json({ error: 'Introduce el código de 6 dígitos generado por tu app autenticadora.' });
      return;
    }
    const row = db
      .prepare('SELECT enabled, secret_encrypted FROM user_mfa WHERE user_id = ?')
      .get(req.session!.uid) as { enabled: number; secret_encrypted: string } | undefined;
    if (!row) {
      res.status(400).json({ error: 'Inicia primero la configuración MFA para generar tu código QR.' });
      return;
    }
    if (row.enabled) {
      res.status(409).json({ error: 'MFA ya se encuentra activado.' });
      return;
    }

    const secret = decryptSecret(row.secret_encrypted);
    if (!verifyTotpCode(secret, code.trim(), 1)) {
      res.status(400).json({ error: 'Código incorrecto o caducado. Comprueba la hora de tu dispositivo e inténtalo de nuevo.' });
      return;
    }

    const { plain, hashes } = generateRecoveryCodes(8);
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE user_mfa SET enabled = 1, recovery_codes_json = ?, verified_at = ?, updated_at = ? WHERE user_id = ?`
    ).run(JSON.stringify(hashes), now, now, req.session!.uid);

    logAudit(req.session!.uid, 'mfa_enabled', 'user', req.session!.uid);
    res.json({ ok: true, recoveryCodes: plain });
  });

  router.post('/auth/mfa/disable', requireAuth, (req: AuthRequest, res) => {
    const { password, code } = req.body as { password?: string; code?: string };
    if (!password || !code) {
      res.status(400).json({ error: 'Introduce tu contraseña actual y el código MFA para desactivar la verificación.' });
      return;
    }
    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.session!.uid) as
      | { password_hash: string }
      | undefined;
    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Contraseña actual incorrecta.' });
      return;
    }

    const row = db
      .prepare('SELECT enabled, secret_encrypted, recovery_codes_json FROM user_mfa WHERE user_id = ?')
      .get(req.session!.uid) as { enabled: number; secret_encrypted: string; recovery_codes_json: string } | undefined;
    if (!row || !row.enabled) {
      res.status(400).json({ error: 'MFA no está activo en tu cuenta.' });
      return;
    }

    const secret = decryptSecret(row.secret_encrypted);
    let ok = verifyTotpCode(secret, code.trim(), 1);
    if (!ok) {
      const inputHash = hashRecoveryCode(code.trim());
      const hashes = JSON.parse(row.recovery_codes_json || '[]') as string[];
      ok = hashes.includes(inputHash);
    }
    if (!ok) {
      res.status(401).json({ error: 'Código MFA inválido.' });
      return;
    }

    db.prepare('DELETE FROM user_mfa WHERE user_id = ?').run(req.session!.uid);
    logAudit(req.session!.uid, 'mfa_disabled', 'user', req.session!.uid);
    res.json({ ok: true });
  });

  router.post('/auth/mfa/recovery-codes/regenerate', requireAuth, (req: AuthRequest, res) => {
    const { code } = req.body as { code?: string };
    if (!code) {
      res.status(400).json({ error: 'Introduce un código de 6 dígitos de tu app autenticadora.' });
      return;
    }
    const row = db
      .prepare('SELECT enabled, secret_encrypted FROM user_mfa WHERE user_id = ?')
      .get(req.session!.uid) as { enabled: number; secret_encrypted: string } | undefined;
    if (!row || !row.enabled) {
      res.status(400).json({ error: 'Activa primero MFA antes de regenerar códigos.' });
      return;
    }
    const secret = decryptSecret(row.secret_encrypted);
    if (!verifyTotpCode(secret, code.trim(), 1)) {
      res.status(401).json({ error: 'Código MFA incorrecto.' });
      return;
    }
    const { plain, hashes } = generateRecoveryCodes(8);
    db.prepare('UPDATE user_mfa SET recovery_codes_json = ?, updated_at = ? WHERE user_id = ?').run(
      JSON.stringify(hashes),
      new Date().toISOString(),
      req.session!.uid
    );
    logAudit(req.session!.uid, 'mfa_recovery_regenerated', 'user', req.session!.uid);
    res.json({ ok: true, recoveryCodes: plain });
  });

  router.post('/auth/change-password', requireAuth, (req: AuthRequest, res) => {
    const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Indica tu contraseña actual y una nueva de al menos 6 caracteres.' });
      return;
    }
    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.session!.uid) as
      | { password_hash: string }
      | undefined;
    if (!user || !verifyPassword(currentPassword, user.password_hash)) {
      res.status(401).json({ error: 'La contraseña actual no es correcta.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.session!.uid);
    logAudit(req.session!.uid, 'change_password', 'user', req.session!.uid);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthRequest, res) => {
    const user = db
      .prepare(
        `SELECT id, email, full_name, phone, avatar_url, role, loyalty_points, preferred_cut_notes, default_city,
                gdpr_consent_at, terms_accepted_at, privacy_policy_version, marketing_consent
         FROM users WHERE id = ?`
      )
      .get(req.session!.uid) as Record<string, unknown> | undefined;
    if (!user) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    const unreadNotifications = (
      db.prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0').get(req.session!.uid) as {
        c: number;
      }
    ).c;
    const mfaRow = db
      .prepare('SELECT enabled FROM user_mfa WHERE user_id = ?')
      .get(req.session!.uid) as { enabled: number } | undefined;
    const currentPrivacyVer = getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION;
    res.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        phone: user.phone,
        avatarUrl: user.avatar_url,
        role: user.role,
        loyaltyPoints: user.loyalty_points,
        preferredCutNotes: user.preferred_cut_notes,
        defaultCity: user.default_city,
        impersonatedBy: req.session!.impersonatedBy || null,
        mfaEnabled: Boolean(mfaRow?.enabled),
        gdprConsentAt: (user.gdpr_consent_at as string | null) || null,
        privacyPolicyVersion: String(user.privacy_policy_version || ''),
        currentPrivacyVersion: currentPrivacyVer,
        marketingConsent: Boolean(user.marketing_consent),
      },
      unreadNotifications,
    });
  });

  // ---------------- CARTO RASTER TILE PROXY (SERVER-SIDE API KEY) ----------------
  const CARTO_TILE_STYLES: Record<string, string> = {
    voyager: 'rastertiles/voyager',
    light_all: 'light_all',
    dark_all: 'dark_all',
  };

  router.get('/maps/tiles/:style/:z/:x/:y.png', async (req, res) => {
    const styleKey = String(req.params.style || '');
    const stylePath = CARTO_TILE_STYLES[styleKey];
    if (!stylePath) {
      res.status(400).json({ error: 'Estilo de mapa no válido' });
      return;
    }

    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    if (
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < 0 ||
      z > 20 ||
      x < 0 ||
      y < 0 ||
      x >= 2 ** z ||
      y >= 2 ** z
    ) {
      res.status(400).json({ error: 'Coordenadas de tesela no válidas' });
      return;
    }

    const cartoKey = (process.env.CARTO_API_KEY || '').trim();
    const upstreamUrl = `https://basemaps.cartocdn.com/${stylePath}/${z}/${x}/${y}.png${
      cartoKey ? `?key=${encodeURIComponent(cartoKey)}` : ''
    }`;

    try {
      const upstream = await fetch(upstreamUrl, {
        headers: { 'User-Agent': 'MYBARBER/1.0 (https://mybarber.es)' },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // ---------------- PUBLIC MARKETPLACE & DISCOVERY ----------------
  router.get('/marketplace/discover', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const modality = String(req.query.modality || 'all');
    const specialty = String(req.query.specialty || 'all');
    const city = String(req.query.city || 'all');
    const minRating = Number(req.query.min_rating || 0);
    const maxPriceEur = Number(req.query.max_price || 0);
    const availableWithin = Number(req.query.available_within || 0); // 30, 60, 120 mins
    const maxDistanceKm = Number(req.query.max_distance_km || 0);
    const rawLat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    const rawLng = req.query.lng !== undefined ? Number(req.query.lng) : NaN;
    const hasUserCoords = Number.isFinite(rawLat) && Number.isFinite(rawLng) && Math.abs(rawLat) <= 90 && Math.abs(rawLng) <= 180;

    const shopsRaw = db
      .prepare(
        `SELECT b.*, br.id as primary_branch_id, br.city, br.postal_code, br.address_line, br.latitude, br.longitude
         FROM barbershops b
         JOIN users bu ON bu.id = b.owner_user_id AND bu.is_active = 1 AND COALESCE(bu.approval_status, 'approved') = 'approved'
         LEFT JOIN branches br ON br.barbershop_id = b.id AND br.is_primary = 1
         WHERE b.status = 'active' AND COALESCE(b.approval_status, 'approved') = 'approved'`
      )
      .all() as Array<Record<string, unknown>>;

    const prosRaw = db
      .prepare(
        `SELECT p.*, u.phone as phone, e.barbershop_id, e.branch_id, bs.name as barbershop_name, bs.slug as barbershop_slug
         FROM professionals p
         JOIN users u ON u.id = p.user_id AND u.is_active = 1 AND COALESCE(u.approval_status, 'approved') = 'approved'
         LEFT JOIN employees e ON e.professional_id = p.id AND e.status = 'active'
         LEFT JOIN barbershops bs ON bs.id = e.barbershop_id
         WHERE COALESCE(p.approval_status, 'approved') = 'approved'
           AND (bs.id IS NULL OR (bs.status = 'active' AND COALESCE(bs.approval_status, 'approved') = 'approved'))
         GROUP BY p.id`
      )
      .all() as Array<Record<string, unknown>>;

    const servicesAll = db.prepare(`SELECT * FROM services WHERE is_active = 1`).all() as Array<Record<string, unknown>>;
    const todayStr = getLocalDateStr();

    const mappedShops = shopsRaw.map((s) => {
      const shopSvcs = servicesAll.filter((sv) => sv.barbershop_id === s.id);
      const minCents = shopSvcs.length ? Math.min(...shopSvcs.map((x) => Number(x.price_cents))) : 2000;
      const branchCount = (
        db.prepare('SELECT COUNT(*) as c FROM branches WHERE barbershop_id = ?').get(String(s.id)) as { c: number }
      ).c;
      const proCount = (
        db.prepare("SELECT COUNT(*) as c FROM employees WHERE barbershop_id = ? AND status = 'active'").get(String(s.id)) as {
          c: number;
        }
      ).c;
      const lat = Number(s.latitude || 40.4168);
      const lng = Number(s.longitude || -3.7038);
      const distanceKm = hasUserCoords ? haversineKm(rawLat, rawLng, lat, lng) : null;
      return {
        ...s,
        latitude: lat,
        longitude: lng,
        city: String(s.city || 'Madrid'),
        address_line: String(s.address_line || ''),
        postal_code: String(s.postal_code || ''),
        distance_km: distanceKm,
        accepted_payment_methods: parseAcceptedMethods(s.accepted_payment_methods_json),
        min_price_cents: minCents,
        branch_count: branchCount,
        pro_count: proCount,
        services: shopSvcs,
      } as unknown as Record<string, unknown> & {
        id: string;
        slug: string;
        name: string;
        city: string;
        address_line: string;
        cover_url: string | null;
        logo_url: string | null;
        rating_avg: number;
        rating_count: number;
        latitude: number;
        longitude: number;
        distance_km: number | null;
        accepted_payment_methods: PaymentMethodCode[];
        min_price_cents: number;
        branch_count: number;
        pro_count: number;
        services: Record<string, unknown>[];
      };
    });

    const mappedPros = prosRaw.map((p) => {
      const proSvcs = servicesAll.filter(
        (sv) => sv.professional_id === p.id || (p.barbershop_id && sv.barbershop_id === p.barbershop_id)
      );
      const minCents = proSvcs.length ? Math.min(...proSvcs.map((x) => Number(x.price_cents))) : 2500;
      const specs = JSON.parse(String(p.specialties_json || '[]')) as string[];
      const badges = JSON.parse(String(p.badges_json || '[]')) as string[];
      const zones = JSON.parse(String(p.coverage_zones_json || '[]')) as string[];

      let nextSlotLabel: string | null = null;
      let availableInWindow = false;
      if (proSvcs.length > 0) {
        const slots = getAvailableSlots({
          professionalId: String(p.id),
          serviceId: String(proSvcs[0].id),
          dateStr: todayStr,
          modality: p.work_mode === 'home' ? 'home' : 'shop',
          branchId: (p.branch_id as string | null) || null,
        });
        if (slots.length > 0) {
          nextSlotLabel = `Hoy ${slots[0].label}`;
          if (availableWithin > 0) {
            const diffMin = (new Date(slots[0].startIso).getTime() - Date.now()) / 60000;
            availableInWindow = diffMin >= 0 && diffMin <= availableWithin;
          }
        }
      }

      const lat = Number(p.home_base_lat || 40.4168);
      const lng = Number(p.home_base_lng || -3.7038);
      const distanceKm = hasUserCoords ? haversineKm(rawLat, rawLng, lat, lng) : null;

      return {
        ...p,
        home_base_lat: lat,
        home_base_lng: lng,
        distance_km: distanceKm,
        specialties: specs,
        badges,
        coverage_zones: zones,
        accepted_payment_methods: parseAcceptedMethods(p.accepted_payment_methods_json),
        min_price_cents: minCents,
        services: proSvcs,
        next_slot_label: nextSlotLabel,
        available_in_window: availableInWindow,
      } as unknown as Record<string, unknown> & {
        id: string;
        slug: string;
        display_name: string;
        avatar_url: string | null;
        home_service_enabled: number;
        home_base_city: string;
        home_base_lat: number;
        home_base_lng: number;
        max_radius_km: number;
        rating_avg: number;
        rating_count: number;
        completed_services_count: number;
        distance_km: number | null;
        specialties: string[];
        badges: string[];
        coverage_zones: string[];
        accepted_payment_methods: PaymentMethodCode[];
        min_price_cents: number;
        services: Record<string, unknown>[];
        next_slot_label: string | null;
        available_in_window: boolean;
      };
    });

    // Dynamic city list derived from actual active shops & home pros
    const citySet = new Set<string>();
    for (const s of mappedShops) {
      if (s.city && s.city.trim()) citySet.add(s.city.trim());
    }
    for (const p of mappedPros) {
      if (p.home_service_enabled && p.home_base_city && String(p.home_base_city).trim()) {
        citySet.add(String(p.home_base_city).trim());
      }
    }
    const availableCities = Array.from(citySet).sort((a, b) => a.localeCompare(b, 'es'));

    // Unfiltered global top-rated barbershop (or top home pro fallback) for Home Hero
    const topShop = [...mappedShops].sort(
      (a, b) => Number(b.rating_avg || 0) - Number(a.rating_avg || 0) || Number(b.rating_count || 0) - Number(a.rating_count || 0)
    )[0];
    const topHomePro = [...mappedPros]
      .filter((p) => Boolean(p.home_service_enabled))
      .sort(
        (a, b) =>
          Number(b.rating_avg || 0) - Number(a.rating_avg || 0) ||
          Number(b.rating_count || 0) - Number(a.rating_count || 0) ||
          Number(b.completed_services_count || 0) - Number(a.completed_services_count || 0)
      )[0];

    const featuredHero = topShop
      ? {
          type: 'shop' as const,
          id: topShop.id,
          slug: topShop.slug,
          name: topShop.name,
          city: topShop.city,
          addressLine: topShop.address_line,
          phone: String(topShop.phone || ''),
          imageUrl: topShop.cover_url || topShop.logo_url || null,
          ratingAvg: Number(topShop.rating_avg || 0),
          ratingCount: Number(topShop.rating_count || 0),
          minPriceCents: topShop.min_price_cents,
          acceptedPaymentMethods: topShop.accepted_payment_methods,
        }
      : topHomePro
      ? {
          type: 'pro' as const,
          id: topHomePro.id,
          slug: topHomePro.slug,
          name: topHomePro.display_name,
          city: String(topHomePro.home_base_city || ''),
          addressLine: `Radio ${topHomePro.max_radius_km} km a domicilio`,
          phone: String(topHomePro.phone || ''),
          imageUrl: topHomePro.avatar_url || null,
          ratingAvg: Number(topHomePro.rating_avg || 0),
          ratingCount: Number(topHomePro.rating_count || 0),
          minPriceCents: topHomePro.min_price_cents,
          acceptedPaymentMethods: topHomePro.accepted_payment_methods,
        }
      : null;

    const barbershops = mappedShops
      .filter((s) => {
        if (modality === 'home') return false;
        if (city !== 'all' && String(s.city || '').toLowerCase() !== city.toLowerCase()) return false;
        if (hasUserCoords && maxDistanceKm > 0 && s.distance_km !== null && s.distance_km > maxDistanceKm) return false;
        if (minRating > 0 && Number(s.rating_avg) < minRating) return false;
        if (maxPriceEur > 0 && s.min_price_cents > maxPriceEur * 100) return false;
        if (q) {
          const hay = `${s.name} ${s.description} ${s.city} ${s.address_line}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (hasUserCoords && a.distance_km !== null && b.distance_km !== null) {
          return a.distance_km - b.distance_km;
        }
        return Number(b.rating_avg || 0) - Number(a.rating_avg || 0) || Number(b.rating_count || 0) - Number(a.rating_count || 0);
      });

    const professionals = mappedPros
      .filter((p) => {
        if (!p.home_service_enabled) return false;
        if (modality === 'shop') return false;
        if (city !== 'all' && String(p.home_base_city || '').toLowerCase() !== city.toLowerCase()) return false;
        if (hasUserCoords && maxDistanceKm > 0 && p.distance_km !== null && p.distance_km > maxDistanceKm) return false;
        if (specialty !== 'all' && !p.specialties.some((sp) => sp.toLowerCase() === specialty.toLowerCase())) return false;
        if (minRating > 0 && Number(p.rating_avg) < minRating) return false;
        if (maxPriceEur > 0 && p.min_price_cents > maxPriceEur * 100) return false;
        if (availableWithin > 0 && !p.available_in_window) return false;
        if (q) {
          const hay = `${p.display_name} ${p.bio} ${p.home_base_city} ${p.specialties.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (hasUserCoords && a.distance_km !== null && b.distance_km !== null) {
          return a.distance_km - b.distance_km;
        }
        return Number(b.rating_avg || 0) - Number(a.rating_avg || 0) || Number(b.rating_count || 0) - Number(a.rating_count || 0);
      });

    const promotions = db
      .prepare(`SELECT * FROM promotions WHERE is_active = 1 ORDER BY is_last_minute DESC`)
      .all();

    res.json({
      serverDomain: SERVER_DOMAIN,
      availableCities,
      featuredHero,
      barbershops,
      professionals,
      promotions,
    });
  });

  router.get('/barbershops/:slug', (req, res) => {
    const shop = db
      .prepare(
        `SELECT b.* FROM barbershops b
         JOIN users bu ON bu.id = b.owner_user_id AND bu.is_active = 1 AND COALESCE(bu.approval_status, 'approved') = 'approved'
         WHERE b.slug = ? AND b.status = 'active' AND COALESCE(b.approval_status, 'approved') = 'approved'`
      )
      .get(req.params.slug) as Record<string, unknown> | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const shopWithMethods = {
      ...shop,
      accepted_payment_methods: parseAcceptedMethods(shop.accepted_payment_methods_json),
    };
    const branches = db.prepare(`SELECT * FROM branches WHERE barbershop_id = ? AND is_active = 1`).all(String(shop.id));
    const seats = db.prepare(`SELECT * FROM seats WHERE barbershop_id = ? AND status = 'active'`).all(String(shop.id));
    const services = db.prepare(`SELECT * FROM services WHERE barbershop_id = ? AND is_active = 1`).all(String(shop.id));
    const team = db
      .prepare(
        `SELECT p.*, u.phone as phone, e.role_title, e.branch_id
         FROM employees e
         JOIN professionals p ON p.id = e.professional_id
         JOIN users u ON u.id = p.user_id AND u.is_active = 1
         WHERE e.barbershop_id = ? AND e.status = 'active'
         GROUP BY p.id`
      )
      .all(String(shop.id));
    const gallery = db
      .prepare(
        `SELECT pi.*, p.display_name as professional_name, p.slug as professional_slug
         FROM portfolio_items pi
         JOIN professionals p ON p.id = pi.professional_id
         WHERE pi.barbershop_id = ? AND pi.moderation_status = 'approved'
         ORDER BY pi.is_featured DESC, pi.created_at DESC`
      )
      .all(String(shop.id));
    const reviews = db
      .prepare(
        `SELECT r.*, u.full_name as client_name, p.display_name as professional_name
         FROM reviews r
         JOIN users u ON u.id = r.client_user_id
         JOIN professionals p ON p.id = r.professional_id
         WHERE r.barbershop_id = ? AND r.moderation_status = 'approved'
         ORDER BY r.created_at DESC`
      )
      .all(String(shop.id));
    const promotions = db
      .prepare(`SELECT * FROM promotions WHERE barbershop_id = ? AND is_active = 1`)
      .all(String(shop.id));

    res.json({ shop: shopWithMethods, branches, seats, services, team, gallery, reviews, promotions });
  });

  router.get('/professionals/:slug', (req, res) => {
    const pro = db
      .prepare(
        `SELECT p.*, u.phone as phone FROM professionals p
         JOIN users u ON u.id = p.user_id AND u.is_active = 1 AND COALESCE(u.approval_status, 'approved') = 'approved'
         WHERE p.slug = ? AND COALESCE(p.approval_status, 'approved') = 'approved'`
      )
      .get(req.params.slug) as Record<string, unknown> | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Profesional no encontrado.' });
      return;
    }
    const proWithMethods = {
      ...pro,
      accepted_payment_methods: parseAcceptedMethods(pro.accepted_payment_methods_json),
    };
    const affiliations = db
      .prepare(
        `SELECT b.id as barbershop_id, b.slug, b.name, b.accepted_payment_methods_json, br.id as branch_id, br.name as branch_name, br.city, br.address_line, br.latitude, br.longitude, e.role_title
         FROM employees e
         JOIN barbershops b ON b.id = e.barbershop_id
         JOIN branches br ON br.id = e.branch_id
         WHERE e.professional_id = ? AND e.status = 'active' AND b.status = 'active' AND COALESCE(b.approval_status, 'approved') = 'approved'`
      )
      .all(String(pro.id));
    const shopIds = affiliations.map((a) => String((a as Record<string, unknown>).barbershop_id));
    let services = db
      .prepare(`SELECT * FROM services WHERE professional_id = ? AND is_active = 1`)
      .all(String(pro.id));
    if (shopIds.length > 0) {
      const shopServices = db
        .prepare(`SELECT * FROM services WHERE barbershop_id = ? AND professional_id IS NULL AND is_active = 1`)
        .all(shopIds[0]);
      services = [...services, ...shopServices];
    }
    const portfolio = db
      .prepare(
        `SELECT * FROM portfolio_items WHERE professional_id = ? AND moderation_status = 'approved'
         ORDER BY is_featured DESC, sort_order ASC, created_at DESC`
      )
      .all(String(pro.id));
    const reviews = db
      .prepare(
        `SELECT r.*, u.full_name as client_name
         FROM reviews r
         JOIN users u ON u.id = r.client_user_id
         WHERE r.professional_id = ? AND r.moderation_status = 'approved'
         ORDER BY r.created_at DESC`
      )
      .all(String(pro.id));
    const schedules = db
      .prepare(`SELECT * FROM schedules WHERE professional_id = ? ORDER BY weekday ASC`)
      .all(String(pro.id));
    const promotions = db
      .prepare(`SELECT * FROM promotions WHERE professional_id = ? AND is_active = 1`)
      .all(String(pro.id));

    res.json({ pro: proWithMethods, affiliations, services, portfolio, reviews, schedules, promotions });
  });

  // ---------------- PORTFOLIO & MULTIMEDIA (WITH MAGIC-BYTE MIME CHECK) ----------------
  router.get('/portfolio', (req, res) => {
    const category = String(req.query.category || 'all');
    const items = db
      .prepare(
        `SELECT pi.*, p.display_name as professional_name, p.slug as professional_slug, p.avatar_url as professional_avatar,
                b.name as barbershop_name, b.slug as barbershop_slug
         FROM portfolio_items pi
         JOIN professionals p ON p.id = pi.professional_id
         LEFT JOIN barbershops b ON b.id = pi.barbershop_id
         WHERE pi.moderation_status = 'approved'
         ORDER BY pi.is_featured DESC, pi.likes_count DESC, pi.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const filtered =
      category === 'all'
        ? items
        : items.filter((i) => String(i.category).toLowerCase() === category.toLowerCase());
    res.json({ items: filtered });
  });

  router.post(
    '/portfolio',
    requireAuth,
    requireRoles('barber', 'independent_pro', 'barbershop_admin', 'superadmin'),
    upload.single('file'),
    (req: AuthRequest, res) => {
      const pro = db
        .prepare('SELECT id FROM professionals WHERE user_id = ?')
        .get(req.session!.uid) as { id: string } | undefined;
      if (!pro) {
        res.status(400).json({ error: 'Solo perfiles profesionales pueden publicar en su portfolio.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Adjunta una imagen (JPG/PNG/WebP) o vídeo (MP4/WebM).' });
        return;
      }
      const detected = detectRealMediaMime(req.file.buffer);
      if (!detected) {
        res.status(400).json({ error: 'Archivo rechazado: firma MIME real no válida o formato no soportado.' });
        return;
      }

      const { title, description, category, serviceId, clientConsentConfirmed } = req.body as {
        title?: string;
        description?: string;
        category?: string;
        serviceId?: string;
        clientConsentConfirmed?: string;
      };
      if (!title || !category) {
        res.status(400).json({ error: 'Título y categoría son obligatorios.' });
        return;
      }

      const filename = `${pro.id}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${detected.ext}`;
      const targetPath = path.resolve(PORTFOLIO_UPLOADS_DIR, filename);
      if (!targetPath.startsWith(PORTFOLIO_UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Ruta de archivo inválida.' });
        return;
      }
      fs.writeFileSync(targetPath, req.file.buffer);

      const emp = db
        .prepare("SELECT barbershop_id FROM employees WHERE professional_id = ? AND status = 'active' LIMIT 1")
        .get(pro.id) as { barbershop_id: string } | undefined;

      const id = `port_${crypto.randomUUID()}`;
      const mediaUrl = `/uploads/portfolio/${filename}`;
      db.prepare(
        `INSERT INTO portfolio_items (id, professional_id, barbershop_id, service_id, media_type, category, title, description, media_url, thumbnail_url, mime_type, file_size_bytes, client_consent_confirmed, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        pro.id,
        emp?.barbershop_id || null,
        serviceId || null,
        detected.mediaType,
        category,
        title.trim(),
        (description || '').trim(),
        mediaUrl,
        mediaUrl,
        detected.mime,
        req.file.size,
        clientConsentConfirmed === 'false' ? 0 : 1,
        new Date().toISOString()
      );

      res.status(201).json({ id, mediaUrl, mediaType: detected.mediaType });
    }
  );

  router.delete('/portfolio/:id', requireAuth, (req: AuthRequest, res) => {
    const item = db.prepare('SELECT id, professional_id, media_url FROM portfolio_items WHERE id = ?').get(req.params.id) as
      | { id: string; professional_id: string; media_url: string }
      | undefined;
    if (!item) {
      res.status(404).json({ error: 'Publicación no encontrada.' });
      return;
    }
    const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (req.session!.role !== 'superadmin' && (!pro || pro.id !== item.professional_id)) {
      res.status(403).json({ error: 'Solo el propietario del portfolio puede eliminar su publicación.' });
      return;
    }
    db.prepare('DELETE FROM portfolio_items WHERE id = ?').run(item.id);
    if (item.media_url.startsWith('/uploads/portfolio/')) {
      const safePath = path.resolve(PORTFOLIO_UPLOADS_DIR, path.basename(item.media_url));
      if (safePath.startsWith(PORTFOLIO_UPLOADS_DIR + path.sep) && fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
    }
    res.json({ ok: true });
  });

  router.post('/portfolio/:id/like', (req, res) => {
    db.prepare('UPDATE portfolio_items SET likes_count = likes_count + 1 WHERE id = ?').run(req.params.id);
    const updated = db.prepare('SELECT likes_count FROM portfolio_items WHERE id = ?').get(req.params.id) as
      | { likes_count: number }
      | undefined;
    res.json({ likesCount: updated?.likes_count ?? 0 });
  });

  router.post('/reports', requireAuth, (req: AuthRequest, res) => {
    const { targetType, targetId, reason } = req.body as {
      targetType?: string;
      targetId?: string;
      reason?: string;
    };
    if (!targetType || !targetId || !reason) {
      res.status(400).json({ error: 'Motivo de denuncia obligatorio.' });
      return;
    }
    db.prepare(
      `INSERT INTO media_reports (id, target_type, target_id, reporter_user_id, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(`rep_${crypto.randomUUID()}`, targetType, targetId, req.session!.uid, reason.trim(), new Date().toISOString());
    res.status(201).json({ ok: true, message: 'Denuncia enviada al equipo de moderación.' });
  });

  // ---------------- GEOCODING PROXY & AVAILABILITY ENGINE ----------------
  router.post('/geocode', async (req, res) => {
    if (!checkAuthRateLimit(`geocode:${req.ip}`, 40, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Límite temporal de búsquedas de dirección alcanzado.' });
      return;
    }
    const { addressLine, city, postalCode } = req.body as {
      addressLine?: string;
      city?: string;
      postalCode?: string;
    };
    if (!addressLine?.trim() && !city?.trim()) {
      res.status(400).json({ error: 'Indica al menos una dirección o ciudad para localizar.' });
      return;
    }
    const geo = await geocodeAddressWithFallback({
      addressLine: addressLine?.trim(),
      city: city?.trim(),
      postalCode: postalCode?.trim(),
    });
    res.json(geo);
  });

  router.post('/availability/home-quote', async (req, res) => {
    const { professionalId, address, lat, lng } = req.body as {
      professionalId?: string;
      address?: string;
      lat?: number;
      lng?: number;
    };
    if (!professionalId || !address) {
      res.status(400).json({ error: 'Indica profesional y dirección de servicio.' });
      return;
    }
    res.json(await calculateHomeServiceQuoteAsync(professionalId, address, lat, lng));
  });

  router.get('/availability/slots', (req, res) => {
    const professionalId = String(req.query.professionalId || '');
    const serviceId = String(req.query.serviceId || '');
    const dateStr = String(req.query.date || getLocalDateStr());
    const modality = (String(req.query.modality || 'shop') === 'home' ? 'home' : 'shop') as 'shop' | 'home';
    let branchId = req.query.branchId ? String(req.query.branchId) : null;
    const travelMinutes = Number(req.query.travelMinutes || 0);

    if (!professionalId || !serviceId) {
      res.status(400).json({ error: 'professionalId y serviceId son obligatorios.' });
      return;
    }

    if (modality === 'shop' && !branchId) {
      const emp = db
        .prepare("SELECT branch_id FROM employees WHERE professional_id = ? AND status = 'active' LIMIT 1")
        .get(professionalId) as { branch_id: string } | undefined;
      if (emp?.branch_id) branchId = emp.branch_id;
    }

    const slots = getAvailableSlots({ professionalId, serviceId, dateStr, modality, branchId, travelMinutes });
    res.json({ date: dateStr, slots });
  });

  router.get('/promotions/validate', (req, res) => {
    const code = String(req.query.code || '').trim();
    const barbershopId = req.query.barbershopId ? String(req.query.barbershopId) : null;
    const professionalId = req.query.professionalId ? String(req.query.professionalId) : null;
    if (!code) {
      res.status(400).json({ error: 'Introduce un código promocional.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const promo = db
      .prepare(
        `SELECT id, title, discount_percent, coupon_code, barbershop_id, professional_id
         FROM promotions
         WHERE UPPER(coupon_code) = UPPER(?)
           AND is_active = 1
           AND starts_at <= ?
           AND ends_at >= ?`
      )
      .get(code, nowIso, nowIso) as
      | {
          id: string;
          title: string;
          discount_percent: number;
          coupon_code: string;
          barbershop_id: string | null;
          professional_id: string | null;
        }
      | undefined;

    const shopMatch = !promo?.barbershop_id || promo.barbershop_id === barbershopId;
    const proMatch = !promo?.professional_id || promo.professional_id === professionalId;
    if (!promo || !shopMatch || !proMatch) {
      res.status(404).json({ error: 'Código promocional inválido, caducado o no válido para esta reserva.' });
      return;
    }
    res.json({
      valid: true,
      couponCode: promo.coupon_code,
      title: promo.title,
      discountPercent: promo.discount_percent,
    });
  });

  router.post('/bookings', requireAuth, (req: AuthRequest, res) => {
    const {
      barbershopId,
      branchId,
      professionalId,
      serviceId,
      modality,
      startIso,
      homeAddress,
      paymentMode,
      paymentMethod,
      couponCode,
      clientNotes,
      source,
    } = req.body as {
      barbershopId?: string | null;
      branchId?: string | null;
      professionalId?: string;
      serviceId?: string;
      modality?: 'shop' | 'home';
      startIso?: string;
      homeAddress?: string;
      paymentMode?: string;
      paymentMethod?: string;
      couponCode?: string;
      clientNotes?: string;
      source?: string;
    };

    if (!professionalId || !serviceId || !startIso) {
      res.status(400).json({ error: 'Faltan datos obligatorios para completar la reserva.' });
      return;
    }
    if (paymentMode && ['online_full', 'deposit', 'home_prepaid'].includes(paymentMode)) {
      res.status(400).json({
        error: 'Los pagos con tarjeta online están deshabilitados actualmente. Solo se permite pago presencial en el establecimiento o al finalizar el servicio.',
      });
      return;
    }

    const proRow = db
      .prepare(
        `SELECT p.id, p.accepted_payment_methods_json
         FROM professionals p
         JOIN users u ON u.id = p.user_id
         WHERE p.id = ? AND u.is_active = 1
           AND COALESCE(u.approval_status, 'approved') = 'approved'
           AND COALESCE(p.approval_status, 'approved') = 'approved'`
      )
      .get(professionalId) as { id: string; accepted_payment_methods_json?: string } | undefined;
    if (!proRow) {
      res.status(404).json({ error: 'Profesional no encontrado, inactivo o pendiente de aprobación.' });
      return;
    }

    const targetModality = modality === 'home' ? 'home' : 'shop';
    const startDate = new Date(startIso);
    if (Number.isNaN(startDate.getTime()) || startDate.getTime() < Date.now() - 60000) {
      res.status(400).json({ error: 'La fecha u hora seleccionada no es válida.' });
      return;
    }

    const dateStr = getLocalDateStr(startDate);
    let travelFeeCents = 0;
    let distanceKm = 0;
    let travelMinutes = 0;

    let resolvedShopId = targetModality === 'shop' ? barbershopId || null : null;
    let resolvedBranchId = targetModality === 'shop' ? branchId || null : null;
    let shopAcceptedJson: unknown = null;

    if (targetModality === 'shop') {
      if (resolvedShopId) {
        const shopRow = db
          .prepare(
            `SELECT id, accepted_payment_methods_json
             FROM barbershops
             WHERE id = ? AND status = 'active' AND COALESCE(approval_status, 'approved') = 'approved'`
          )
          .get(resolvedShopId) as { id: string; accepted_payment_methods_json?: string } | undefined;
        if (!shopRow) {
          res.status(404).json({ error: 'Barbería no disponible actualmente.' });
          return;
        }
        shopAcceptedJson = shopRow.accepted_payment_methods_json;
      }
      if (resolvedBranchId) {
        const brRow = db
          .prepare(
            resolvedShopId
              ? 'SELECT id FROM branches WHERE id = ? AND barbershop_id = ? AND is_active = 1'
              : 'SELECT id FROM branches WHERE id = ? AND is_active = 1'
          )
          .get(...(resolvedShopId ? [resolvedBranchId, resolvedShopId] : [resolvedBranchId]));
        if (!brRow) {
          res.status(404).json({ error: 'Sucursal no disponible.' });
          return;
        }
      } else {
        const emp = db
          .prepare(
            resolvedShopId
              ? "SELECT branch_id FROM employees WHERE professional_id = ? AND barbershop_id = ? AND status = 'active' LIMIT 1"
              : "SELECT barbershop_id, branch_id FROM employees WHERE professional_id = ? AND status = 'active' LIMIT 1"
          )
          .get(...(resolvedShopId ? [professionalId, resolvedShopId] : [professionalId])) as
          | { barbershop_id?: string; branch_id: string }
          | undefined;
        if (emp?.branch_id) {
          resolvedBranchId = emp.branch_id;
          if (!resolvedShopId && emp.barbershop_id) {
            resolvedShopId = emp.barbershop_id;
            const linkedShop = db
              .prepare("SELECT accepted_payment_methods_json FROM barbershops WHERE id = ? AND status = 'active'")
              .get(resolvedShopId) as { accepted_payment_methods_json?: string } | undefined;
            shopAcceptedJson = linkedShop?.accepted_payment_methods_json ?? null;
          }
        } else if (resolvedShopId) {
          const primaryBr = db
            .prepare('SELECT id FROM branches WHERE barbershop_id = ? AND is_active = 1 ORDER BY is_primary DESC LIMIT 1')
            .get(resolvedShopId) as { id: string } | undefined;
          resolvedBranchId = primaryBr?.id || null;
        }
      }
    }

    const acceptedMethods =
      targetModality === 'shop' && resolvedShopId && shopAcceptedJson
        ? parseAcceptedMethods(shopAcceptedJson)
        : parseAcceptedMethods(proRow.accepted_payment_methods_json);
    const chosenMethod = (paymentMethod || '').trim().toLowerCase() as PaymentMethodCode;
    if (paymentMethod && !acceptedMethods.includes(chosenMethod)) {
      res.status(400).json({ error: 'El método de pago presencial elegido no está habilitado por este negocio.' });
      return;
    }
    const finalPaymentMethod: PaymentMethodCode = paymentMethod ? chosenMethod : acceptedMethods[0];

    if (targetModality === 'home') {
      if (!homeAddress || homeAddress.trim().length < 5) {
        res.status(400).json({ error: 'Indica la dirección completa para el servicio a domicilio.' });
        return;
      }
      const quote = calculateHomeServiceQuote(professionalId, homeAddress);
      if (!quote.covered) {
        res.status(400).json({ error: quote.reason || 'Fuera de zona de cobertura.' });
        return;
      }
      travelFeeCents = quote.travelFeeCents;
      distanceKm = quote.distanceKm;
      travelMinutes = quote.estimatedTravelMinutes;
    }

    const bookingSource =
      source === 'shop_direct_agenda' && ['barbershop_admin', 'barber', 'superadmin'].includes(req.session!.role)
        ? 'shop_direct_agenda'
        : 'marketplace';

    try {
      db.exec('BEGIN IMMEDIATE');
      expireStaleBookingLocks();

      const service = db
        .prepare('SELECT * FROM services WHERE id = ? AND is_active = 1')
        .get(serviceId) as Record<string, unknown> | undefined;
      if (!service) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Servicio no disponible.' });
        return;
      }

      // Re-verify real-time slot availability inside exclusive transaction to prevent double bookings
      const available = getAvailableSlots({
        professionalId,
        serviceId,
        dateStr,
        modality: targetModality,
        branchId: resolvedBranchId,
        travelMinutes,
      });

      const matchedSlot = available.find((s) => Math.abs(new Date(s.startIso).getTime() - startDate.getTime()) < 60000);
      if (!matchedSlot) {
        db.exec('ROLLBACK');
        res.status(409).json({
          error: 'Ese horario o sillón acaba de ocuparse. Por favor selecciona otro tramo disponible.',
        });
        return;
      }

      let discountCents = 0;
      let appliedCoupon: string | null = null;
      if (couponCode && couponCode.trim()) {
        const nowIso = new Date().toISOString();
        const promo = db
          .prepare(
            `SELECT * FROM promotions
             WHERE UPPER(coupon_code) = UPPER(?)
               AND is_active = 1
               AND starts_at <= ?
               AND ends_at >= ?`
          )
          .get(couponCode.trim(), nowIso, nowIso) as
          | {
              discount_percent: number;
              coupon_code: string;
              barbershop_id: string | null;
              professional_id: string | null;
            }
          | undefined;

        const targetShopForPromo = resolvedShopId || (service.barbershop_id as string | null) || null;
        const shopMatch = !promo?.barbershop_id || promo.barbershop_id === targetShopForPromo;
        const proMatch = !promo?.professional_id || promo.professional_id === professionalId;

        if (!promo || !shopMatch || !proMatch) {
          db.exec('ROLLBACK');
          res.status(400).json({ error: 'Código promocional inválido, caducado o no aplicable a este servicio.' });
          return;
        }
        discountCents = Math.round((Number(service.price_cents) * promo.discount_percent) / 100);
        appliedCoupon = promo.coupon_code;
      }

      const servicePriceCents = Number(service.price_cents);
      const totalCents = Math.max(0, servicePriceCents + travelFeeCents - discountCents);

      // Compute marketplace commission on backend (shop custom rule -> modality rule -> active barbershop bonuses)
      let commissionPercent = 0;
      let appliedBonusFeeCreditCents = 0;
      if (bookingSource !== 'shop_direct_agenda') {
        const priorCount = (
          db
            .prepare(
              `SELECT COUNT(*) as c FROM bookings
               WHERE client_user_id = ? AND professional_id = ? AND status = 'completed'`
            )
            .get(req.session!.uid, professionalId) as { c: number }
        ).c;
        let rule: { new_client_percent: number; recurring_client_percent: number } | undefined;
        if (resolvedShopId) {
          rule = db
            .prepare(
              `SELECT new_client_percent, recurring_client_percent
               FROM commission_rules
               WHERE scope = 'barbershop' AND target_id = ? AND is_active = 1
               LIMIT 1`
            )
            .get(resolvedShopId) as { new_client_percent: number; recurring_client_percent: number } | undefined;
        }
        if (!rule) {
          const ruleScope = targetModality === 'home' ? 'home_service' : 'global';
          rule = db
            .prepare(`SELECT new_client_percent, recurring_client_percent FROM commission_rules WHERE scope = ? AND is_active = 1`)
            .get(ruleScope) as { new_client_percent: number; recurring_client_percent: number } | undefined;
        }
        commissionPercent = priorCount === 0 ? (rule?.new_client_percent ?? 12) : (rule?.recurring_client_percent ?? 5);

        if (resolvedShopId) {
          const nowIso = new Date().toISOString();
          const discBonus = db
            .prepare(
              `SELECT MAX(discount_percent) as max_pct
               FROM barbershop_bonuses
               WHERE barbershop_id = ? AND bonus_type = 'commission_discount' AND is_active = 1
                 AND (expires_at IS NULL OR expires_at = '' OR expires_at >= ?)`
            )
            .get(resolvedShopId, nowIso) as { max_pct: number | null } | undefined;
          if (discBonus?.max_pct && discBonus.max_pct > 0) {
            const pct = Math.min(100, Math.max(0, Number(discBonus.max_pct)));
            commissionPercent = Math.round(commissionPercent * (1 - pct / 100) * 100) / 100;
          }
        }
      }

      let platformFeeCents = Math.round((totalCents * commissionPercent) / 100);
      if (resolvedShopId && platformFeeCents > 0) {
        const nowIso = new Date().toISOString();
        const creditBonuses = db
          .prepare(
            `SELECT id, remaining_credit_cents
             FROM barbershop_bonuses
             WHERE barbershop_id = ? AND bonus_type = 'fee_credit' AND is_active = 1 AND remaining_credit_cents > 0
               AND (expires_at IS NULL OR expires_at = '' OR expires_at >= ?)
             ORDER BY created_at ASC`
          )
          .all(resolvedShopId, nowIso) as Array<{ id: string; remaining_credit_cents: number }>;
        for (const cb of creditBonuses) {
          if (platformFeeCents <= 0) break;
          const used = Math.min(platformFeeCents, Number(cb.remaining_credit_cents));
          if (used > 0) {
            platformFeeCents -= used;
            appliedBonusFeeCreditCents += used;
            db.prepare('UPDATE barbershop_bonuses SET remaining_credit_cents = remaining_credit_cents - ? WHERE id = ?').run(
              used,
              cb.id
            );
          }
        }
      }
      const sellerNetCents = totalCents - platformFeeCents;
      const mode = 'in_shop';
      const initialStatus = 'confirmed';
      const payStatus = 'unpaid';

      const id = `bkg_${crypto.randomUUID()}`;
      const code = `MB-${crypto.randomInt(100000, 999999)}`;
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO bookings (
          id, booking_code, client_user_id, barbershop_id, branch_id, professional_id, seat_id, service_id,
          modality, source, status, starts_at, ends_at, home_address, distance_km, estimated_travel_minutes,
          service_price_cents, travel_fee_cents, discount_cents, total_cents,
          commission_percent, platform_fee_cents, seller_net_cents, payment_mode, payment_method, payment_status, coupon_code, client_notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        code,
        req.session!.uid,
        resolvedShopId,
        resolvedBranchId,
        professionalId,
        matchedSlot.seatId,
        serviceId,
        targetModality,
        bookingSource,
        initialStatus,
        matchedSlot.startIso,
        matchedSlot.endIso,
        homeAddress || null,
        distanceKm,
        travelMinutes,
        servicePriceCents,
        travelFeeCents,
        discountCents,
        totalCents,
        commissionPercent,
        platformFeeCents,
        sellerNetCents,
        mode,
        finalPaymentMethod,
        payStatus,
        appliedCoupon,
        clientNotes || null,
        now
      );

      const proUser = db.prepare('SELECT user_id, display_name FROM professionals WHERE id = ?').get(professionalId) as
        | { user_id: string; display_name: string }
        | undefined;
      const clientRow = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(req.session!.uid) as
        | { email: string; full_name: string }
        | undefined;
      notifyUser(
        req.session!.uid,
        'booking_confirmed',
        `Reserva ${code} confirmada`,
        `Cita confirmada con ${proUser?.display_name || 'profesional'} el ${dateStr} a las ${matchedSlot.label}.`
      );
      if (clientRow?.email) {
        dispatchSmtpTemplateAsync(clientRow.email, 'booking_confirmed', {
          client_name: clientRow.full_name,
          booking_code: code,
          service_name: String(service.name),
          date_time: `${dateStr} ${matchedSlot.label}`,
        });
      }
      if (proUser) {
        notifyUser(
          proUser.user_id,
          targetModality === 'home' ? 'new_home_booking' : 'new_booking',
          `Nueva reserva ${code}`,
          `Modalidad ${targetModality === 'home' ? 'a domicilio' : 'en local'} para el ${dateStr} a las ${matchedSlot.label}.`
        );
      }

      db.exec('COMMIT');
      res.status(201).json({
        booking: {
          id,
          bookingCode: code,
          status: initialStatus,
          startsAt: matchedSlot.startIso,
          endsAt: matchedSlot.endIso,
          seatName: matchedSlot.seatName,
          totalCents,
          paymentMode: mode,
          paymentMethod: finalPaymentMethod,
          paymentStatus: payStatus,
          bonusFeeCreditAppliedCents: appliedBonusFeeCreditCents,
        },
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'Error al procesar la reserva.' });
    }
  });

  router.get('/bookings', requireAuth, (req: AuthRequest, res) => {
    const role = req.session!.role;
    const uid = req.session!.uid;
    let rows: Array<Record<string, unknown>> = [];

    const baseSelect = `
      SELECT bk.*, u.full_name as client_name, u.phone as client_phone, u.preferred_cut_notes as client_cut_notes,
             p.display_name as professional_name, p.slug as professional_slug,
             s.name as service_name, s.duration_minutes,
             bs.name as barbershop_name, br.name as branch_name, st.name as seat_name,
             EXISTS(SELECT 1 FROM reviews rv WHERE rv.booking_id = bk.id) as has_review
      FROM bookings bk
      JOIN users u ON u.id = bk.client_user_id
      JOIN professionals p ON p.id = bk.professional_id
      JOIN services s ON s.id = bk.service_id
      LEFT JOIN barbershops bs ON bs.id = bk.barbershop_id
      LEFT JOIN branches br ON br.id = bk.branch_id
      LEFT JOIN seats st ON st.id = bk.seat_id
    `;

    if (role === 'superadmin') {
      rows = db.prepare(`${baseSelect} ORDER BY bk.starts_at DESC`).all() as Array<Record<string, unknown>>;
    } else if (role === 'barbershop_admin') {
      const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(uid) as
        | { id: string }
        | undefined;
      if (shop) {
        rows = db
          .prepare(`${baseSelect} WHERE bk.barbershop_id = ? ORDER BY bk.starts_at DESC`)
          .all(shop.id) as Array<Record<string, unknown>>;
      }
    } else if (role === 'barber' || role === 'independent_pro') {
      const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(uid) as
        | { id: string }
        | undefined;
      if (pro) {
        rows = db
          .prepare(`${baseSelect} WHERE bk.professional_id = ? ORDER BY bk.starts_at DESC`)
          .all(pro.id) as Array<Record<string, unknown>>;
      }
    } else {
      rows = db
        .prepare(`${baseSelect} WHERE bk.client_user_id = ? ORDER BY bk.starts_at DESC`)
        .all(uid) as Array<Record<string, unknown>>;
    }

    res.json({ bookings: rows });
  });

  router.patch('/bookings/:id/status', requireAuth, (req: AuthRequest, res) => {
    const { status } = req.body as { status?: string };
    const allowedStatuses = ['confirmed', 'in_progress', 'completed', 'canceled', 'no_show', 'refunded'];
    if (!status || !allowedStatuses.includes(status)) {
      res.status(400).json({ error: 'Estado de reserva no válido.' });
      return;
    }

    const bkg = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!bkg) {
      res.status(404).json({ error: 'Reserva no encontrada.' });
      return;
    }

    // Strict ownership & tenant authorization check
    const uid = req.session!.uid;
    const role = req.session!.role;
    const isClientOwner = bkg.client_user_id === uid && status === 'canceled';
    let isAuthorizedStaff = role === 'superadmin';

    if (role === 'barbershop_admin' && bkg.barbershop_id) {
      const shop = db.prepare('SELECT id FROM barbershops WHERE id = ? AND owner_user_id = ?').get(String(bkg.barbershop_id), uid);
      if (shop) isAuthorizedStaff = true;
    } else if (role === 'barber' || role === 'independent_pro') {
      const pro = db.prepare('SELECT id FROM professionals WHERE id = ? AND user_id = ?').get(String(bkg.professional_id), uid);
      if (pro) isAuthorizedStaff = true;
    }

    if (!isClientOwner && !isAuthorizedStaff) {
      res.status(403).json({ error: 'No autorizado para cambiar el estado de esta reserva.' });
      return;
    }

    const currentStatus = String(bkg.status);
    if (currentStatus === status) {
      res.json({ ok: true, status, unchanged: true });
      return;
    }
    if (['canceled', 'no_show', 'refunded'].includes(currentStatus)) {
      res.status(409).json({ error: `La reserva ya está en estado "${currentStatus}" y no puede modificarse.` });
      return;
    }
    if (currentStatus === 'completed' && status !== 'refunded') {
      res.status(409).json({ error: 'Una reserva completada solo puede pasar a estado reembolsado.' });
      return;
    }

    db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(status, String(bkg.id));

    if (status === 'completed') {
      db.prepare('UPDATE professionals SET completed_services_count = completed_services_count + 1 WHERE id = ?').run(
        String(bkg.professional_id)
      );
      db.prepare('UPDATE users SET loyalty_points = loyalty_points + 25 WHERE id = ?').run(String(bkg.client_user_id));
      notifyUser(String(bkg.client_user_id), 'booking_completed', 'Cita completada (+25 pts)', `Ya puedes valorar tu servicio (${bkg.booking_code}).`);
    } else if (status === 'canceled') {
      notifyUser(String(bkg.client_user_id), 'booking_canceled', `Reserva ${bkg.booking_code} cancelada`, 'Se ha liberado el hueco de agenda.');
      const clientRow = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(String(bkg.client_user_id)) as
        | { email: string; full_name: string }
        | undefined;
      if (clientRow?.email) {
        dispatchSmtpTemplateAsync(clientRow.email, 'booking_canceled', {
          client_name: clientRow.full_name,
          booking_code: String(bkg.booking_code),
        });
      }
      // Smart Waitlist Alert
      const targetDate = String(bkg.starts_at).slice(0, 10);
      const waiters = db
        .prepare(
          `SELECT id, client_user_id FROM waitlist_entries
           WHERE professional_id = ? AND target_date = ? AND status = 'waiting'`
        )
        .all(String(bkg.professional_id), targetDate) as Array<{ id: string; client_user_id: string }>;
      for (const w of waiters) {
        db.prepare(`UPDATE waitlist_entries SET status = 'notified' WHERE id = ?`).run(w.id);
        notifyUser(
          w.client_user_id,
          'waitlist_slot_opened',
          'Hueco liberado por cancelación',
          `Se acaba de liberar un turno el ${targetDate}. Reserva ahora antes de que se ocupe.`
        );
      }
    } else if (status === 'refunded') {
      db.prepare("UPDATE bookings SET payment_status = 'refunded' WHERE id = ?").run(String(bkg.id));
      db.prepare("UPDATE payments SET status = 'refunded' WHERE booking_id = ?").run(String(bkg.id));
    }

    res.json({ ok: true, status });
  });

  router.post('/waitlist', requireAuth, (req: AuthRequest, res) => {
    const { barbershopId, professionalId, serviceId, targetDate, preferredWindow } = req.body as {
      barbershopId?: string;
      professionalId?: string;
      serviceId?: string;
      targetDate?: string;
      preferredWindow?: string;
    };
    if (!professionalId || !serviceId || !targetDate) {
      res.status(400).json({ error: 'Indica profesional, servicio y fecha.' });
      return;
    }
    const id = `wl_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO waitlist_entries (id, client_user_id, barbershop_id, professional_id, service_id, target_date, preferred_window, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.session!.uid, barbershopId || null, professionalId, serviceId, targetDate, preferredWindow || 'any', new Date().toISOString());
    res.status(201).json({ id, message: 'Añadido a la lista de espera inteligente. Te avisaremos si hay una cancelación.' });
  });

  // ---------------- REVIEWS, FAVORITES, CLIENT PROFILE & GDPR ----------------
  router.post('/reviews', requireAuth, (req: AuthRequest, res) => {
    const { bookingId, overallRating, qualityRating, punctualityRating, valueRating, hygieneRating, homeComfortRating, comment } =
      req.body as {
        bookingId?: string;
        overallRating?: number;
        qualityRating?: number;
        punctualityRating?: number;
        valueRating?: number;
        hygieneRating?: number;
        homeComfortRating?: number | null;
        comment?: string;
      };

    if (!bookingId || !overallRating || !comment) {
      res.status(400).json({ error: 'Selecciona puntuación y escribe tu opinión.' });
      return;
    }
    const bkg = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as Record<string, unknown> | undefined;
    if (!bkg || bkg.client_user_id !== req.session!.uid) {
      res.status(403).json({ error: 'Solo el cliente titular de la cita puede valorarla.' });
      return;
    }
    if (bkg.status !== 'completed') {
      res.status(400).json({ error: 'Solo se permiten valoraciones en reservas completadas.' });
      return;
    }
    const pro = db.prepare('SELECT user_id FROM professionals WHERE id = ?').get(String(bkg.professional_id)) as
      | { user_id: string }
      | undefined;
    if (pro && pro.user_id === req.session!.uid) {
      res.status(400).json({ error: 'No están permitidas las autovaloraciones.' });
      return;
    }

    const clamp = (v: number | undefined, fallback: number) => Math.min(5, Math.max(1, Math.round(Number(v || fallback))));
    try {
      db.prepare(
        `INSERT INTO reviews (id, booking_id, client_user_id, professional_id, barbershop_id, overall_rating, quality_rating, punctuality_rating, value_rating, hygiene_rating, home_comfort_rating, comment, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `rev_${crypto.randomUUID()}`,
        bookingId,
        req.session!.uid,
        String(bkg.professional_id),
        bkg.barbershop_id ? String(bkg.barbershop_id) : null,
        clamp(overallRating, 5),
        clamp(qualityRating, overallRating),
        clamp(punctualityRating, overallRating),
        clamp(valueRating, overallRating),
        clamp(hygieneRating, overallRating),
        bkg.modality === 'home' ? clamp(homeComfortRating ?? overallRating, overallRating) : null,
        comment.trim(),
        new Date().toISOString()
      );
      recalculateRatings(String(bkg.professional_id), bkg.barbershop_id ? String(bkg.barbershop_id) : null);
      res.status(201).json({ ok: true });
    } catch {
      res.status(409).json({ error: 'Esta reserva ya ha sido valorada.' });
    }
  });

  router.post('/favorites/toggle', requireAuth, (req: AuthRequest, res) => {
    const { targetType, targetId } = req.body as { targetType?: string; targetId?: string };
    if (!targetType || !targetId) {
      res.status(400).json({ error: 'Destino inválido.' });
      return;
    }
    const existing = db
      .prepare('SELECT id FROM favorites WHERE client_user_id = ? AND target_type = ? AND target_id = ?')
      .get(req.session!.uid, targetType, targetId) as { id: string } | undefined;
    if (existing) {
      db.prepare('DELETE FROM favorites WHERE id = ?').run(existing.id);
      res.json({ favorited: false });
    } else {
      db.prepare(
        'INSERT INTO favorites (id, client_user_id, target_type, target_id, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(`fav_${crypto.randomUUID()}`, req.session!.uid, targetType, targetId, new Date().toISOString());
      res.json({ favorited: true });
    }
  });

  router.get('/client/dashboard', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const favs = db.prepare('SELECT * FROM favorites WHERE client_user_id = ?').all(uid);
    const favoriteShops = db
      .prepare(
        `SELECT f.id as favorite_id, bs.id, bs.slug, bs.name, bs.logo_url, bs.rating_avg, bs.rating_count,
                br.city, br.address_line
         FROM favorites f
         JOIN barbershops bs ON f.target_type = 'barbershop' AND f.target_id = bs.id
         LEFT JOIN branches br ON br.barbershop_id = bs.id AND br.is_primary = 1
         WHERE f.client_user_id = ? AND bs.status = 'active'
         ORDER BY f.created_at DESC`
      )
      .all(uid);
    const favoritePros = db
      .prepare(
        `SELECT f.id as favorite_id, p.id, p.slug, p.display_name, p.avatar_url, p.work_mode, p.home_base_city, p.rating_avg, p.rating_count
         FROM favorites f
         JOIN professionals p ON f.target_type = 'professional' AND f.target_id = p.id
         WHERE f.client_user_id = ?
         ORDER BY f.created_at DESC`
      )
      .all(uid);
    const waitlist = db
      .prepare(
        `SELECT wl.*, p.display_name as professional_name, p.slug as professional_slug,
                s.name as service_name, bs.name as barbershop_name
         FROM waitlist_entries wl
         JOIN professionals p ON p.id = wl.professional_id
         JOIN services s ON s.id = wl.service_id
         LEFT JOIN barbershops bs ON bs.id = wl.barbershop_id
         WHERE wl.client_user_id = ?
         ORDER BY wl.created_at DESC`
      )
      .all(uid);
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(uid);
    const payments = db
      .prepare(
        `SELECT py.*, bk.booking_code, bk.starts_at as booking_starts_at, bk.modality,
                s.name as service_name, bs.name as barbershop_name, p.display_name as professional_name
         FROM payments py
         JOIN bookings bk ON bk.id = py.booking_id
         JOIN services s ON s.id = bk.service_id
         JOIN professionals p ON p.id = bk.professional_id
         LEFT JOIN barbershops bs ON bs.id = bk.barbershop_id
         WHERE bk.client_user_id = ? ORDER BY py.created_at DESC`
      )
      .all(uid);
    const nowIso = new Date().toISOString();
    const coupons = db
      .prepare(
        `SELECT pr.*, bs.name as barbershop_name, p.display_name as professional_name
         FROM promotions pr
         LEFT JOIN barbershops bs ON bs.id = pr.barbershop_id
         LEFT JOIN professionals p ON p.id = pr.professional_id
         WHERE pr.is_active = 1 AND pr.ends_at >= ?
         ORDER BY pr.discount_percent DESC`
      )
      .all(nowIso);
    res.json({ favorites: favs, favoriteShops, favoritePros, waitlist, notifications, payments, coupons });
  });

  router.delete('/client/waitlist/:id', requireAuth, (req: AuthRequest, res) => {
    const info = db
      .prepare('DELETE FROM waitlist_entries WHERE id = ? AND client_user_id = ?')
      .run(req.params.id, req.session!.uid);
    if (!info.changes) {
      res.status(404).json({ error: 'Entrada de lista de espera no encontrada.' });
      return;
    }
    res.json({ ok: true });
  });

  router.patch('/client/profile', requireAuth, (req: AuthRequest, res) => {
    const { fullName, phone, preferredCutNotes, defaultCity } = req.body as {
      fullName?: string;
      phone?: string;
      preferredCutNotes?: string;
      defaultCity?: string;
    };
    db.prepare(
      `UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone),
       preferred_cut_notes = COALESCE(?, preferred_cut_notes), default_city = COALESCE(?, default_city)
       WHERE id = ?`
    ).run(fullName?.trim() || null, phone !== undefined ? phone.trim() : null, preferredCutNotes ?? null, defaultCity?.trim() || null, req.session!.uid);
    res.json({ ok: true });
  });

  router.post('/client/notifications/read-all', requireAuth, (req: AuthRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.session!.uid);
    res.json({ ok: true });
  });

  function buildGdprExportPayload(uid: string) {
    const cfg = getPlatformConfig();
    const profile = db
      .prepare(
        `SELECT id, email, full_name, phone, role, loyalty_points, preferred_cut_notes, default_city,
                gdpr_consent_at, terms_accepted_at, privacy_policy_version, marketing_consent, marketing_consent_at, created_at
         FROM users WHERE id = ?`
      )
      .get(uid);
    const consentLogs = db
      .prepare(
        `SELECT id, consent_type, granted, policy_version, ip_address, created_at
         FROM gdpr_consent_logs WHERE user_id = ? ORDER BY created_at DESC`
      )
      .all(uid);
    const bookings = db.prepare('SELECT * FROM bookings WHERE client_user_id = ? ORDER BY created_at DESC').all(uid);
    const reviews = db.prepare('SELECT * FROM reviews WHERE client_user_id = ? ORDER BY created_at DESC').all(uid);
    const favorites = db.prepare('SELECT target_type, target_id, created_at FROM favorites WHERE client_user_id = ?').all(uid);
    const waitlist = db.prepare('SELECT * FROM waitlist_entries WHERE client_user_id = ?').all(uid);
    const notifications = db
      .prepare('SELECT id, channel, event_type, title, body, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC')
      .all(uid);
    const chatMessages = db
      .prepare('SELECT id, thread_id, body, created_at FROM chat_messages WHERE sender_user_id = ? ORDER BY created_at DESC LIMIT 500')
      .all(uid);
    const ownedBarbershops = db.prepare('SELECT * FROM barbershops WHERE owner_user_id = ?').all(uid);
    const professionalProfile = db.prepare('SELECT * FROM professionals WHERE user_id = ?').get(uid) || null;
    logAudit(uid, 'gdpr_export', 'user', uid, 'Portabilidad de datos (Art. 15 y 20 RGPD)');
    return {
      exportedAt: new Date().toISOString(),
      domain: cfg.server_domain || SERVER_DOMAIN,
      dataController: {
        name: cfg.legal_controller_name || 'MYBARBER',
        taxId: cfg.legal_tax_id || '',
        dpoEmail: cfg.legal_dpo_email || `privacidad@${SERVER_DOMAIN}`,
      },
      profile,
      consentLogs,
      bookings,
      reviews,
      favorites,
      waitlist,
      notifications,
      chatMessages,
      ownedBarbershops,
      professionalProfile,
    };
  }

  router.get('/client/gdpr-export', requireAuth, (req: AuthRequest, res) => {
    res.json(buildGdprExportPayload(req.session!.uid));
  });

  router.get('/gdpr/export', requireAuth, (req: AuthRequest, res) => {
    res.json(buildGdprExportPayload(req.session!.uid));
  });

  router.get('/gdpr/summary', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const cfg = getPlatformConfig();
    const user = db
      .prepare(
        `SELECT id, email, full_name, role, gdpr_consent_at, terms_accepted_at, privacy_policy_version, marketing_consent, marketing_consent_at, created_at
         FROM users WHERE id = ?`
      )
      .get(uid) as
      | {
          id: string;
          email: string;
          full_name: string;
          role: string;
          gdpr_consent_at: string | null;
          terms_accepted_at: string | null;
          privacy_policy_version: string | null;
          marketing_consent: number;
          marketing_consent_at: string | null;
          created_at: string;
        }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    const currentVersion = cfg.privacy_policy_version || CURRENT_PRIVACY_VERSION;
    const consentLogs = db
      .prepare(
        `SELECT id, consent_type, granted, policy_version, created_at
         FROM gdpr_consent_logs
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .all(uid);

    res.json({
      gdprConsentAt: user.gdpr_consent_at || null,
      termsAcceptedAt: user.terms_accepted_at || user.gdpr_consent_at || null,
      privacyPolicyVersion: user.privacy_policy_version || '',
      currentPrivacyVersion: currentVersion,
      needsPolicyReconsent: !user.gdpr_consent_at || user.privacy_policy_version !== currentVersion,
      marketingConsent: Boolean(user.marketing_consent),
      marketingConsentAt: user.marketing_consent_at || null,
      retentionMonths: Number(cfg.legal_retention_months || 36),
      dpoEmail: cfg.legal_dpo_email || `privacidad@${SERVER_DOMAIN}`,
      controllerName: cfg.legal_controller_name || 'MYBARBER',
      consentLogs,
    });
  });

  router.post('/gdpr/accept-policy', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const { acceptPrivacy, marketingConsent } = (req.body || {}) as {
      acceptPrivacy?: boolean;
      marketingConsent?: boolean;
    };
    if (acceptPrivacy !== true) {
      res.status(400).json({ error: 'Debes confirmar la aceptación de la Política de Privacidad y Condiciones.' });
      return;
    }
    const user = db.prepare('SELECT id, email, marketing_consent FROM users WHERE id = ?').get(uid) as
      | { id: string; email: string; marketing_consent: number }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    const now = new Date().toISOString();
    const activeVersion = getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION;
    const hasMarketingField = typeof marketingConsent === 'boolean';
    const nextMarketing = hasMarketingField ? (marketingConsent ? 1 : 0) : user.marketing_consent;

    db.prepare(
      `UPDATE users
       SET gdpr_consent_at = ?,
           terms_accepted_at = ?,
           privacy_policy_version = ?,
           marketing_consent = ?,
           marketing_consent_at = CASE WHEN ? THEN ? ELSE marketing_consent_at END,
           gdpr_consent_ip = ?
       WHERE id = ?`
    ).run(now, now, activeVersion, nextMarketing, hasMarketingField ? 1 : 0, now, (req.ip || '').slice(0, 64), uid);

    recordGdprConsent({
      userId: uid,
      email: user.email,
      consentType: 'privacy_terms',
      granted: true,
      policyVersion: activeVersion,
      ipAddress: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });
    if (hasMarketingField) {
      recordGdprConsent({
        userId: uid,
        email: user.email,
        consentType: 'marketing',
        granted: Boolean(marketingConsent),
        policyVersion: activeVersion,
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
      });
    }
    logAudit(uid, 'gdpr_policy_accepted', 'user', uid, `Versión ${activeVersion}`);
    res.json({
      ok: true,
      gdprConsentAt: now,
      privacyPolicyVersion: activeVersion,
      marketingConsent: Boolean(nextMarketing),
    });
  });

  router.patch('/gdpr/consents', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const { marketingConsent } = (req.body || {}) as { marketingConsent?: boolean };
    if (typeof marketingConsent !== 'boolean') {
      res.status(400).json({ error: 'Indica un valor válido para el consentimiento.' });
      return;
    }
    const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(uid) as
      | { id: string; email: string }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    const now = new Date().toISOString();
    const activeVersion = getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION;
    db.prepare('UPDATE users SET marketing_consent = ?, marketing_consent_at = ? WHERE id = ?').run(
      marketingConsent ? 1 : 0,
      now,
      uid
    );
    recordGdprConsent({
      userId: uid,
      email: user.email,
      consentType: 'marketing',
      granted: marketingConsent,
      policyVersion: activeVersion,
      ipAddress: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });
    logAudit(
      uid,
      marketingConsent ? 'gdpr_marketing_granted' : 'gdpr_marketing_withdrawn',
      'user',
      uid,
      'Preferencias RGPD actualizadas por el usuario'
    );
    res.json({ ok: true, marketingConsent, marketingConsentAt: now });
  });

  router.delete('/gdpr/account', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    if (req.session!.impersonatedBy) {
      res.status(403).json({ error: 'No se puede eliminar una cuenta desde una sesión de soporte delegada.' });
      return;
    }
    const { password, confirmText } = (req.body || {}) as { password?: string; confirmText?: string };
    if (!password || !password.trim()) {
      res.status(400).json({ error: 'Introduce tu contraseña actual para confirmar la supresión definitiva de tu cuenta.' });
      return;
    }
    if (confirmText !== undefined && confirmText.trim().toUpperCase() !== 'ELIMINAR') {
      res.status(400).json({ error: 'Escribe ELIMINAR para confirmar el borrado definitivo de tus datos.' });
      return;
    }

    const target = db
      .prepare('SELECT id, email, password_hash, role FROM users WHERE id = ?')
      .get(uid) as { id: string; email: string; password_hash: string; role: string } | undefined;
    if (!target) {
      res.status(404).json({ error: 'Cuenta no encontrada.' });
      return;
    }

    if (target.role === 'superadmin') {
      const superCount = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'superadmin' AND is_active = 1`).get() as { c: number }).c;
      if (superCount <= 1) {
        res.status(403).json({ error: 'No puedes eliminar la única cuenta Superadministrador activa de la plataforma.' });
        return;
      }
    }

    const envPasscode = process.env.SUPERADMIN_PASSCODE;
    const matchesEnv = Boolean(target.role === 'superadmin' && envPasscode && timingSafePasscodeMatch(password, envPasscode));
    if (!matchesEnv && (!target.password_hash || !verifyPassword(password, target.password_hash))) {
      res.status(401).json({ error: 'Contraseña incorrecta.' });
      return;
    }

    const anonHash = crypto.createHash('sha256').update(target.email).digest('hex').slice(0, 12);
    const anonEmail = `suprimido_${anonHash}@anonimizado.rgpd`;
    const activeVersion = getPlatformConfig().privacy_policy_version || CURRENT_PRIVACY_VERSION;

    try {
      db.exec('BEGIN IMMEDIATE');
      const ownedShops = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').all(target.id) as Array<{ id: string }>;
      for (const s of ownedShops) {
        deleteBarbershopCascade(s.id);
      }
      const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(target.id) as { id: string } | undefined;
      if (pro) {
        deleteProfessionalCascade(pro.id);
      }
      db.prepare(`DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE client_user_id = ?)`).run(target.id);
      db.prepare(`DELETE FROM reviews WHERE client_user_id = ? OR booking_id IN (SELECT id FROM bookings WHERE client_user_id = ?)`).run(
        target.id,
        target.id
      );
      db.prepare(`DELETE FROM waitlist_entries WHERE client_user_id = ?`).run(target.id);
      db.prepare(`DELETE FROM bookings WHERE client_user_id = ?`).run(target.id);
      db.prepare(`DELETE FROM favorites WHERE client_user_id = ?`).run(target.id);
      db.prepare(`DELETE FROM notifications WHERE user_id = ?`).run(target.id);
      db.prepare(`DELETE FROM email_verification_codes WHERE user_id = ? OR email = ?`).run(target.id, target.email);
      db.prepare(`DELETE FROM pending_registrations WHERE email = ?`).run(target.email);
      db.prepare(`UPDATE media_reports SET reporter_user_id = NULL WHERE reporter_user_id = ?`).run(target.id);
      db.prepare(`UPDATE platform_invitations SET invited_by_user_id = NULL WHERE invited_by_user_id = ?`).run(target.id);
      db.prepare(`UPDATE platform_invitations SET accepted_user_id = NULL WHERE accepted_user_id = ?`).run(target.id);
      db.prepare(`UPDATE barbershop_bonuses SET granted_by_user_id = NULL WHERE granted_by_user_id = ?`).run(target.id);
      db.prepare(
        `UPDATE gdpr_consent_logs SET user_id = NULL, subject_email = ?, ip_address = '', user_agent = '' WHERE user_id = ? OR subject_email = ?`
      ).run(anonEmail, target.id, target.email);
      recordGdprConsent({
        userId: null,
        email: anonEmail,
        consentType: 'privacy_terms',
        granted: false,
        policyVersion: activeVersion,
      });
      db.prepare(`UPDATE audit_logs SET actor_user_id = NULL WHERE actor_user_id = ?`).run(target.id);
      db.prepare(`UPDATE audit_logs SET delegated_target_user_id = NULL WHERE delegated_target_user_id = ?`).run(target.id);
      db.prepare(`DELETE FROM users WHERE id = ?`).run(target.id);
      logAudit(null, 'gdpr_erasure', 'user', anonHash, 'Supresión de cuenta por el interesado (Art. 17 RGPD)');
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo completar la supresión de datos: ${(err as Error).message}` });
    }
  });

  // ---------------- PROFESSIONAL & INDEPENDENT PRO PANEL ----------------
  router.get('/pro/overview', requireAuth, requireRoles('barber', 'independent_pro', 'superadmin'), (req: AuthRequest, res) => {
    const pro = db
      .prepare(
        `SELECT p.*, u.phone as phone
         FROM professionals p
         JOIN users u ON u.id = p.user_id
         WHERE p.user_id = ?`
      )
      .get(req.session!.uid) as
      | Record<string, unknown>
      | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Perfil profesional no encontrado.' });
      return;
    }
    const proId = String(pro.id);
    const services = db.prepare('SELECT * FROM services WHERE professional_id = ?').all(proId);
    const schedules = db.prepare('SELECT * FROM schedules WHERE professional_id = ? ORDER BY weekday ASC').all(proId);
    const blocks = db.prepare('SELECT * FROM schedule_blocks WHERE professional_id = ? ORDER BY starts_at DESC').all(proId);
    const portfolio = db
      .prepare('SELECT * FROM portfolio_items WHERE professional_id = ? ORDER BY sort_order ASC, created_at DESC')
      .all(proId);
    const reviews = db
      .prepare(
        `SELECT rv.*, u.full_name as client_name
         FROM reviews rv
         JOIN users u ON u.id = rv.client_user_id
         WHERE rv.professional_id = ? AND rv.moderation_status = 'approved'
         ORDER BY rv.created_at DESC`
      )
      .all(proId);
    const earnings = db
      .prepare(
        `SELECT COALESCE(SUM(total_cents), 0) as gross_cents,
                COALESCE(SUM(platform_fee_cents), 0) as fee_cents,
                COALESCE(SUM(seller_net_cents), 0) as net_cents,
                COUNT(*) as completed_count
         FROM bookings WHERE professional_id = ? AND status = 'completed'`
      )
      .get(proId);

    res.json({
      pro: {
        ...pro,
        accepted_payment_methods: parseAcceptedMethods(pro.accepted_payment_methods_json),
      },
      services,
      schedules,
      blocks,
      portfolio,
      reviews,
      earnings,
    });
  });

  router.patch('/pro/profile', requireAuth, requireRoles('barber', 'independent_pro'), async (req: AuthRequest, res) => {
    const pro = db.prepare('SELECT id, home_base_city FROM professionals WHERE user_id = ?').get(req.session!.uid) as
      | { id: string; home_base_city: string }
      | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Perfil no encontrado.' });
      return;
    }
    const {
      displayName,
      phone,
      bio,
      yearsExperience,
      specialties,
      homeServiceEnabled,
      homeBaseCity,
      homeBaseLat,
      homeBaseLng,
      maxRadiusKm,
      travelFeeCents,
      minAdvanceMinutes,
      coverageZones,
      acceptedPaymentMethods,
    } = req.body as Record<string, unknown>;

    let nextAcceptedMethodsJson: string | null = null;
    if (acceptedPaymentMethods !== undefined) {
      const normalized = normalizePaymentMethodsInput(acceptedPaymentMethods);
      if (!normalized || normalized.length === 0) {
        res.status(400).json({ error: 'Selecciona al menos un método de pago presencial (Efectivo, Tarjeta o Bizum).' });
        return;
      }
      nextAcceptedMethodsJson = JSON.stringify(normalized);
    }

    let nextLat: number | null =
      typeof homeBaseLat === 'number' && Number.isFinite(homeBaseLat) && Math.abs(homeBaseLat) <= 90 ? homeBaseLat : null;
    let nextLng: number | null =
      typeof homeBaseLng === 'number' && Number.isFinite(homeBaseLng) && Math.abs(homeBaseLng) <= 180 ? homeBaseLng : null;
    if ((nextLat === null || nextLng === null) && typeof homeBaseCity === 'string' && homeBaseCity.trim()) {
      const geo = await geocodeAddressWithFallback({ city: homeBaseCity.trim() });
      nextLat = geo.lat;
      nextLng = geo.lng;
    }

    const specJson = Array.isArray(specialties)
      ? JSON.stringify(specialties)
      : typeof specialties === 'string'
      ? JSON.stringify(specialties.split(',').map((s) => s.trim()).filter(Boolean))
      : null;

    const zonesJson = Array.isArray(coverageZones)
      ? JSON.stringify(coverageZones)
      : typeof coverageZones === 'string'
      ? JSON.stringify(coverageZones.split(',').map((s) => s.trim()).filter(Boolean))
      : null;

    db.prepare(
      `UPDATE professionals SET
        display_name = COALESCE(?, display_name),
        bio = COALESCE(?, bio),
        years_experience = COALESCE(?, years_experience),
        specialties_json = COALESCE(?, specialties_json),
        home_service_enabled = COALESCE(?, home_service_enabled),
        home_base_city = COALESCE(?, home_base_city),
        home_base_lat = COALESCE(?, home_base_lat),
        home_base_lng = COALESCE(?, home_base_lng),
        max_radius_km = COALESCE(?, max_radius_km),
        travel_fee_cents = COALESCE(?, travel_fee_cents),
        min_advance_minutes = COALESCE(?, min_advance_minutes),
        coverage_zones_json = COALESCE(?, coverage_zones_json),
        accepted_payment_methods_json = COALESCE(?, accepted_payment_methods_json)
       WHERE id = ?`
    ).run(
      displayName ? String(displayName).trim() : null,
      bio !== undefined ? String(bio).trim() : null,
      typeof yearsExperience === 'number' && Number.isFinite(yearsExperience) ? Math.max(0, Math.round(yearsExperience)) : null,
      specJson,
      typeof homeServiceEnabled === 'boolean' ? (homeServiceEnabled ? 1 : 0) : null,
      homeBaseCity ? String(homeBaseCity).trim() : null,
      nextLat,
      nextLng,
      typeof maxRadiusKm === 'number' && Number.isFinite(maxRadiusKm) ? Math.max(1, Math.round(maxRadiusKm)) : null,
      typeof travelFeeCents === 'number' && Number.isFinite(travelFeeCents) ? Math.max(0, Math.round(travelFeeCents)) : null,
      typeof minAdvanceMinutes === 'number' && Number.isFinite(minAdvanceMinutes) ? Math.max(15, Math.round(minAdvanceMinutes)) : null,
      zonesJson,
      nextAcceptedMethodsJson,
      pro.id
    );
    if (typeof phone === 'string' && phone.trim()) {
      db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone.trim(), req.session!.uid);
    }
    res.json({ ok: true, homeBaseLat: nextLat, homeBaseLng: nextLng });
  });

  router.post(
    '/pro/avatar',
    requireAuth,
    requireRoles('barber', 'independent_pro'),
    upload.single('file'),
    (req: AuthRequest, res) => {
      const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(req.session!.uid) as
        | { id: string }
        | undefined;
      if (!pro) {
        res.status(404).json({ error: 'Perfil no encontrado.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Selecciona una imagen JPG, PNG o WebP.' });
        return;
      }
      const detected = detectRealMediaMime(req.file.buffer);
      if (!detected || detected.mediaType !== 'image') {
        res.status(400).json({ error: 'Solo se permiten imágenes reales JPG, PNG o WebP.' });
        return;
      }
      const filename = `pro_${crypto.randomUUID()}.${detected.ext}`;
      const absTarget = path.resolve(PROFILE_UPLOADS_DIR, path.basename(filename));
      if (!absTarget.startsWith(PROFILE_UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Ruta de archivo inválida.' });
        return;
      }
      fs.writeFileSync(absTarget, req.file.buffer);
      const url = `/uploads/profiles/${filename}`;
      db.prepare('UPDATE professionals SET avatar_url = ? WHERE id = ?').run(url, pro.id);
      db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(url, req.session!.uid);
      res.status(201).json({ ok: true, avatarUrl: url });
    }
  );

  router.post('/pro/services', requireAuth, requireRoles('barber', 'independent_pro'), (req: AuthRequest, res) => {
    const pro = db.prepare('SELECT id, work_mode FROM professionals WHERE user_id = ?').get(req.session!.uid) as
      | { id: string; work_mode: string }
      | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Perfil no encontrado.' });
      return;
    }
    const { name, category, description, durationMinutes, priceCents, modality } = req.body as {
      name?: string;
      category?: string;
      description?: string;
      durationMinutes?: number;
      priceCents?: number;
      modality?: string;
    };
    if (!name || !durationMinutes || priceCents === undefined || Number(durationMinutes) <= 0 || Number(priceCents) < 0) {
      res.status(400).json({ error: 'Nombre, duración (>0) y precio (>=0) son obligatorios.' });
      return;
    }
    const allowedMod = ['shop', 'home', 'both'].includes(modality || '') ? modality! : pro.work_mode === 'shop' ? 'shop' : 'home';
    const id = `svc_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO services (id, professional_id, category, name, description, duration_minutes, price_cents, modality)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, pro.id, category || 'Degradados', name.trim(), description || '', Math.round(Number(durationMinutes)), Math.round(Number(priceCents)), allowedMod);
    res.status(201).json({ id });
  });

  router.patch('/pro/services/:id', requireAuth, requireRoles('barber', 'independent_pro'), (req: AuthRequest, res) => {
    const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Perfil no encontrado.' });
      return;
    }
    const existing = db.prepare('SELECT id FROM services WHERE id = ? AND professional_id = ?').get(req.params.id, pro.id);
    if (!existing) {
      res.status(404).json({ error: 'Servicio no encontrado en tu perfil.' });
      return;
    }
    const { name, category, durationMinutes, priceCents, modality, isActive } = req.body as {
      name?: string;
      category?: string;
      durationMinutes?: number;
      priceCents?: number;
      modality?: string;
      isActive?: boolean;
    };
    if (durationMinutes !== undefined && (!Number.isFinite(Number(durationMinutes)) || Number(durationMinutes) <= 0)) {
      res.status(400).json({ error: 'Duración inválida.' });
      return;
    }
    if (priceCents !== undefined && (!Number.isFinite(Number(priceCents)) || Number(priceCents) < 0)) {
      res.status(400).json({ error: 'Precio inválido.' });
      return;
    }
    db.prepare(
      `UPDATE services SET
        name = COALESCE(?, name),
        category = COALESCE(?, category),
        duration_minutes = COALESCE(?, duration_minutes),
        price_cents = COALESCE(?, price_cents),
        modality = COALESCE(?, modality),
        is_active = COALESCE(?, is_active)
       WHERE id = ? AND professional_id = ?`
    ).run(
      name ? name.trim() : null,
      category || null,
      durationMinutes !== undefined ? Math.round(Number(durationMinutes)) : null,
      priceCents !== undefined ? Math.round(Number(priceCents)) : null,
      modality && ['shop', 'home', 'both'].includes(modality) ? modality : null,
      typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
      req.params.id,
      pro.id
    );
    res.json({ ok: true });
  });

  router.delete('/pro/services/:id', requireAuth, requireRoles('barber', 'independent_pro'), (req: AuthRequest, res) => {
    const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Perfil no encontrado.' });
      return;
    }
    const existing = db.prepare('SELECT id FROM services WHERE id = ? AND professional_id = ?').get(req.params.id, pro.id);
    if (!existing) {
      res.status(404).json({ error: 'Servicio no encontrado en tu perfil.' });
      return;
    }
    const hasBookings = db.prepare('SELECT id FROM bookings WHERE service_id = ? LIMIT 1').get(req.params.id);
    if (hasBookings) {
      db.prepare('UPDATE services SET is_active = 0 WHERE id = ? AND professional_id = ?').run(req.params.id, pro.id);
    } else {
      db.prepare('DELETE FROM services WHERE id = ? AND professional_id = ?').run(req.params.id, pro.id);
    }
    res.json({ ok: true });
  });

  router.put('/pro/schedules', requireAuth, requireRoles('barber', 'independent_pro'), (req: AuthRequest, res) => {
    const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Perfil no encontrado.' });
      return;
    }
    const { days } = req.body as {
      days?: Array<{
        weekday: number;
        enabled: boolean;
        start_time: string;
        end_time: string;
        break_start?: string | null;
        break_end?: string | null;
      }>;
    };
    if (!Array.isArray(days)) {
      res.status(400).json({ error: 'Formato de horario semanal inválido.' });
      return;
    }
    const emp = db
      .prepare('SELECT branch_id FROM employees WHERE professional_id = ? LIMIT 1')
      .get(pro.id) as { branch_id: string } | undefined;
    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare('DELETE FROM schedules WHERE professional_id = ?').run(pro.id);
      const ins = db.prepare(
        `INSERT INTO schedules (id, professional_id, branch_id, weekday, start_time, end_time, break_start, break_end)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const d of days) {
        if (!d.enabled || d.weekday < 0 || d.weekday > 6) continue;
        ins.run(
          `sch_${crypto.randomUUID()}`,
          pro.id,
          emp?.branch_id || null,
          d.weekday,
          d.start_time || '09:30',
          d.end_time || '20:30',
          d.break_start || null,
          d.break_end || null
        );
      }
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo guardar el horario: ${(err as Error).message}` });
    }
  });

  router.post('/pro/blocks', requireAuth, requireRoles('barber', 'independent_pro'), (req: AuthRequest, res) => {
    const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Perfil no encontrado.' });
      return;
    }
    const { reason, startsAt, endsAt, notes } = req.body as {
      reason?: string;
      startsAt?: string;
      endsAt?: string;
      notes?: string;
    };
    if (!reason || !startsAt || !endsAt) {
      res.status(400).json({ error: 'Indica motivo, inicio y fin del bloqueo.' });
      return;
    }
    const id = `blk_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO schedule_blocks (id, professional_id, reason, starts_at, ends_at, notes) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, pro.id, reason.trim(), startsAt, endsAt, notes || '');
    res.status(201).json({ id });
  });

  router.delete('/pro/blocks/:id', requireAuth, requireRoles('barber', 'independent_pro'), (req: AuthRequest, res) => {
    const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!pro) {
      res.status(404).json({ error: 'Perfil no encontrado.' });
      return;
    }
    const info = db
      .prepare('DELETE FROM schedule_blocks WHERE id = ? AND professional_id = ?')
      .run(req.params.id, pro.id);
    if (!info.changes) {
      res.status(404).json({ error: 'Bloqueo no encontrado.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---------------- BARBERSHOP ADMIN PANEL (STRICT TENANT ISOLATION) ----------------
  router.get('/shop/overview', requireAuth, requireRoles('barbershop_admin', 'superadmin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT * FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | Record<string, unknown>
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'No administras ningún establecimiento todavía.' });
      return;
    }
    const shopId = String(shop.id);
    const branches = db.prepare('SELECT * FROM branches WHERE barbershop_id = ?').all(shopId);
    const seats = db.prepare('SELECT * FROM seats WHERE barbershop_id = ?').all(shopId);
    const services = db.prepare('SELECT * FROM services WHERE barbershop_id = ?').all(shopId);
    const employees = db
      .prepare(
        `SELECT e.*, p.display_name, p.slug, p.avatar_url, p.bio, p.years_experience,
                p.specialties_json, p.rating_avg, p.completed_services_count, u.email as user_email, u.phone as user_phone
         FROM employees e
         JOIN professionals p ON p.id = e.professional_id
         LEFT JOIN users u ON u.id = p.user_id
         WHERE e.barbershop_id = ?
         ORDER BY p.display_name ASC`
      )
      .all(shopId) as Array<Record<string, unknown>>;
    const employeeSchedules = db
      .prepare(
        `SELECT s.* FROM schedules s
         JOIN employees e ON e.professional_id = s.professional_id
         WHERE e.barbershop_id = ?
         ORDER BY s.weekday ASC`
      )
      .all(shopId);
    const promotions = db.prepare('SELECT * FROM promotions WHERE barbershop_id = ?').all(shopId);
    const plans = db.prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY monthly_price_cents ASC').all();
    const financials = db
      .prepare(
        `SELECT COALESCE(SUM(total_cents), 0) as gross_cents,
                COALESCE(SUM(seller_net_cents), 0) as net_cents,
                COUNT(*) as total_bookings,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_bookings
         FROM bookings WHERE barbershop_id = ?`
      )
      .get(shopId);
    const payments = db
      .prepare(
        `SELECT py.*, bk.booking_code, u.full_name as client_name
         FROM payments py
         LEFT JOIN bookings bk ON bk.id = py.booking_id
         LEFT JOIN users u ON u.id = bk.client_user_id
         WHERE py.barbershop_id = ?
         ORDER BY py.created_at DESC
         LIMIT 60`
      )
      .all(shopId);
    const bonuses = db
      .prepare(
        `SELECT * FROM barbershop_bonuses
         WHERE barbershop_id = ? AND is_active = 1
         ORDER BY created_at DESC`
      )
      .all(shopId);
    const commissionRule =
      db
        .prepare(
          `SELECT * FROM commission_rules
           WHERE scope = 'barbershop' AND target_id = ? AND is_active = 1
           LIMIT 1`
        )
        .get(shopId) ||
      db.prepare(`SELECT * FROM commission_rules WHERE scope = 'global' AND is_active = 1 LIMIT 1`).get();
    const reviews = db
      .prepare(
        `SELECT rv.*, u.full_name as client_name, p.display_name as professional_name
         FROM reviews rv
         JOIN users u ON u.id = rv.client_user_id
         JOIN professionals p ON p.id = rv.professional_id
         WHERE rv.barbershop_id = ? AND rv.moderation_status = 'approved'
         ORDER BY rv.created_at DESC
         LIMIT 50`
      )
      .all(shopId);
    const clients = db
      .prepare(
        `SELECT u.id as client_user_id, u.full_name, u.phone, u.email, u.preferred_cut_notes,
                COUNT(bk.id) as visits_count,
                SUM(CASE WHEN bk.status = 'completed' THEN 1 ELSE 0 END) as completed_count,
                COALESCE(SUM(CASE WHEN bk.status != 'canceled' AND bk.status != 'refunded' THEN bk.total_cents ELSE 0 END), 0) as total_spent_cents,
                MAX(bk.starts_at) as last_visit_at
         FROM bookings bk
         JOIN users u ON u.id = bk.client_user_id
         WHERE bk.barbershop_id = ?
         GROUP BY u.id
         ORDER BY last_visit_at DESC`
      )
      .all(shopId);

    res.json({
      shop: {
        ...shop,
        accepted_payment_methods: parseAcceptedMethods(shop.accepted_payment_methods_json),
      },
      branches,
      seats,
      services,
      employees,
      employeeSchedules,
      promotions,
      plans,
      financials,
      payments,
      bonuses,
      commissionRule,
      reviews,
      clients,
    });
  });

  router.patch('/shop/profile', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const { name, description, phone, email, instagram, acceptedPaymentMethods } = req.body as {
      name?: string;
      description?: string;
      phone?: string;
      email?: string;
      instagram?: string;
      acceptedPaymentMethods?: unknown;
    };
    if (name !== undefined && !name.trim()) {
      res.status(400).json({ error: 'El nombre de la barbería no puede estar vacío.' });
      return;
    }
    let nextAcceptedMethodsJson: string | null = null;
    if (acceptedPaymentMethods !== undefined) {
      const normalized = normalizePaymentMethodsInput(acceptedPaymentMethods);
      if (!normalized || normalized.length === 0) {
        res.status(400).json({ error: 'Selecciona al menos un método de pago presencial (Efectivo, Tarjeta o Bizum).' });
        return;
      }
      nextAcceptedMethodsJson = JSON.stringify(normalized);
    }
    db.prepare(
      `UPDATE barbershops SET
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        phone = COALESCE(?, phone),
        email = COALESCE(?, email),
        instagram = COALESCE(?, instagram),
        accepted_payment_methods_json = COALESCE(?, accepted_payment_methods_json)
       WHERE id = ?`
    ).run(
      name ? name.trim() : null,
      description !== undefined ? description.trim() : null,
      phone !== undefined ? phone.trim() : null,
      email !== undefined ? email.trim() : null,
      instagram !== undefined ? instagram.trim() : null,
      nextAcceptedMethodsJson,
      shop.id
    );
    logAudit(req.session!.uid, 'update_shop_profile', 'barbershop', shop.id);
    res.json({ ok: true });
  });

  router.post(
    '/shop/media',
    requireAuth,
    requireRoles('barbershop_admin'),
    upload.single('file'),
    (req: AuthRequest, res) => {
      const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
        | { id: string }
        | undefined;
      if (!shop) {
        res.status(404).json({ error: 'Barbería no encontrada.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Selecciona una imagen JPG, PNG o WebP.' });
        return;
      }
      const detected = detectRealMediaMime(req.file.buffer);
      if (!detected || detected.mediaType !== 'image') {
        res.status(400).json({ error: 'Solo se permiten imágenes reales JPG, PNG o WebP.' });
        return;
      }
      const kind = String((req.body as { kind?: string }).kind || 'logo') === 'cover' ? 'cover' : 'logo';
      const filename = `shop_${kind}_${crypto.randomUUID()}.${detected.ext}`;
      const absTarget = path.resolve(PROFILE_UPLOADS_DIR, path.basename(filename));
      if (!absTarget.startsWith(PROFILE_UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Ruta de archivo inválida.' });
        return;
      }
      fs.writeFileSync(absTarget, req.file.buffer);
      const url = `/uploads/profiles/${filename}`;
      if (kind === 'cover') {
        db.prepare('UPDATE barbershops SET cover_url = ? WHERE id = ?').run(url, shop.id);
      } else {
        db.prepare('UPDATE barbershops SET logo_url = ? WHERE id = ?').run(url, shop.id);
      }
      logAudit(req.session!.uid, `upload_shop_${kind}`, 'barbershop', shop.id);
      res.status(201).json({ ok: true, kind, url });
    }
  );

  router.post('/shop/branches', requireAuth, requireRoles('barbershop_admin'), async (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const { name, addressLine, city, postalCode, phone, latitude, longitude } = req.body as {
      name?: string;
      addressLine?: string;
      city?: string;
      postalCode?: string;
      phone?: string;
      latitude?: number;
      longitude?: number;
    };
    if (!name || !addressLine || !city) {
      res.status(400).json({ error: 'Nombre, dirección y ciudad obligatorios.' });
      return;
    }
    let lat = typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90 ? latitude : NaN;
    let lng = typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180 ? longitude : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      const geo = await geocodeAddressWithFallback({
        addressLine: addressLine.trim(),
        city: city.trim(),
        postalCode: (postalCode || '').trim(),
      });
      lat = geo.lat;
      lng = geo.lng;
    }
    const id = `br_${crypto.randomUUID()}`;
    const hours = JSON.stringify({ mon: '09:30-20:30', tue: '09:30-20:30', wed: '09:30-20:30', thu: '09:30-20:30', fri: '09:30-20:30', sat: '10:00-19:00', sun: 'closed' });
    db.prepare(
      `INSERT INTO branches (id, barbershop_id, name, address_line, city, postal_code, latitude, longitude, phone, opening_hours_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, shop.id, name.trim(), addressLine.trim(), city.trim(), postalCode || '28001', lat, lng, phone || '', hours);
    res.status(201).json({ id, latitude: lat, longitude: lng });
  });

  router.patch('/shop/branches/:id', requireAuth, requireRoles('barbershop_admin'), async (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const branch = db
      .prepare('SELECT id, address_line, city, postal_code, latitude, longitude FROM branches WHERE id = ? AND barbershop_id = ?')
      .get(req.params.id, shop.id) as
      | { id: string; address_line: string; city: string; postal_code: string; latitude: number; longitude: number }
      | undefined;
    if (!branch) {
      res.status(404).json({ error: 'Sucursal no encontrada.' });
      return;
    }
    const { name, addressLine, city, postalCode, phone, openingHours, latitude, longitude } = req.body as {
      name?: string;
      addressLine?: string;
      city?: string;
      postalCode?: string;
      phone?: string;
      openingHours?: Record<string, string>;
      latitude?: number;
      longitude?: number;
    };

    let nextLat: number | null =
      typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90 ? latitude : null;
    let nextLng: number | null =
      typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180 ? longitude : null;

    if ((nextLat === null || nextLng === null) && (addressLine !== undefined || city !== undefined || postalCode !== undefined)) {
      const geo = await geocodeAddressWithFallback({
        addressLine: addressLine !== undefined ? addressLine.trim() : branch.address_line,
        city: city !== undefined ? city.trim() : branch.city,
        postalCode: postalCode !== undefined ? postalCode.trim() : branch.postal_code,
        fallbackLat: branch.latitude,
        fallbackLng: branch.longitude,
      });
      nextLat = geo.lat;
      nextLng = geo.lng;
    }

    db.prepare(
      `UPDATE branches SET
        name = COALESCE(?, name),
        address_line = COALESCE(?, address_line),
        city = COALESCE(?, city),
        postal_code = COALESCE(?, postal_code),
        latitude = COALESCE(?, latitude),
        longitude = COALESCE(?, longitude),
        phone = COALESCE(?, phone),
        opening_hours_json = COALESCE(?, opening_hours_json)
       WHERE id = ? AND barbershop_id = ?`
    ).run(
      name ? name.trim() : null,
      addressLine ? addressLine.trim() : null,
      city ? city.trim() : null,
      postalCode !== undefined ? postalCode.trim() : null,
      nextLat,
      nextLng,
      phone !== undefined ? phone.trim() : null,
      openingHours ? JSON.stringify(openingHours) : null,
      req.params.id,
      shop.id
    );
    res.json({ ok: true, latitude: nextLat ?? branch.latitude, longitude: nextLng ?? branch.longitude });
  });

  router.post('/shop/seats', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const { branchId, code, name, professionalId } = req.body as {
      branchId?: string;
      code?: string;
      name?: string;
      professionalId?: string;
    };
    if (!professionalId || !professionalId.trim()) {
      res.status(400).json({ error: 'Toda silla debe ir asignada a un peluquero. Sin persona no hay silla.' });
      return;
    }
    const emp = db
      .prepare("SELECT id, branch_id FROM employees WHERE barbershop_id = ? AND professional_id = ? AND status = 'active'")
      .get(shop.id, professionalId.trim()) as { id: string; branch_id: string } | undefined;
    if (!emp) {
      res.status(400).json({ error: 'El peluquero seleccionado no pertenece al equipo activo de tu barbería.' });
      return;
    }
    const targetBranchId = branchId || emp.branch_id;
    const ownsBranch = db.prepare('SELECT id FROM branches WHERE id = ? AND barbershop_id = ?').get(targetBranchId, shop.id);
    if (!ownsBranch || !code || !name) {
      res.status(400).json({ error: 'Sucursal inválida o faltan código y nombre de la silla.' });
      return;
    }
    const id = `seat_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO seats (id, barbershop_id, branch_id, code, name, status, allowed_professional_ids_json)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`
    ).run(id, shop.id, targetBranchId, code.trim().toUpperCase(), name.trim(), JSON.stringify([professionalId.trim()]));
    logAudit(req.session!.uid, 'create_shop_seat', 'seat', id, null, { professionalId: professionalId.trim() });
    res.status(201).json({ id });
  });

  router.patch('/shop/seats/:id', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const existingSeat = db
      .prepare('SELECT id FROM seats WHERE id = ? AND barbershop_id = ?')
      .get(req.params.id, shop.id);
    if (!existingSeat) {
      res.status(404).json({ error: 'Silla no encontrada en tu barbería.' });
      return;
    }
    const { status, name, code, professionalId } = req.body as {
      status?: string;
      name?: string;
      code?: string;
      professionalId?: string;
    };
    let nextProsJson: string | null = null;
    if (professionalId !== undefined) {
      if (!professionalId.trim()) {
        res.status(400).json({ error: 'La silla debe tener un peluquero asignado. Sin persona no hay silla.' });
        return;
      }
      const emp = db
        .prepare("SELECT id FROM employees WHERE barbershop_id = ? AND professional_id = ? AND status = 'active'")
        .get(shop.id, professionalId.trim());
      if (!emp) {
        res.status(400).json({ error: 'El peluquero seleccionado no pertenece al equipo activo de tu barbería.' });
        return;
      }
      nextProsJson = JSON.stringify([professionalId.trim()]);
    }
    const validStatus = status && ['active', 'maintenance', 'inactive'].includes(status) ? status : null;
    db.prepare(
      `UPDATE seats SET
        status = COALESCE(?, status),
        name = COALESCE(?, name),
        code = COALESCE(?, code),
        allowed_professional_ids_json = COALESCE(?, allowed_professional_ids_json)
       WHERE id = ? AND barbershop_id = ?`
    ).run(
      validStatus,
      name ? name.trim() : null,
      code ? code.trim().toUpperCase() : null,
      nextProsJson,
      req.params.id,
      shop.id
    );
    res.json({ ok: true });
  });

  router.delete('/shop/seats/:id', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const seat = db
      .prepare('SELECT id, code, name FROM seats WHERE id = ? AND barbershop_id = ?')
      .get(req.params.id, shop.id) as { id: string; code: string; name: string } | undefined;
    if (!seat) {
      res.status(404).json({ error: 'Silla no encontrada en tu barbería.' });
      return;
    }
    const activeBookings = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM bookings
           WHERE seat_id = ? AND barbershop_id = ? AND status IN ('pending', 'confirmed', 'in_progress')`
        )
        .get(seat.id, shop.id) as { c: number }
    ).c;
    if (activeBookings > 0) {
      res.status(409).json({
        error: `Esta silla tiene ${activeBookings} cita(s) activa(s) o pendiente(s). Complétalas o cancélalas antes de borrarla.`,
      });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare('UPDATE bookings SET seat_id = NULL WHERE seat_id = ? AND barbershop_id = ?').run(seat.id, shop.id);
      db.prepare('DELETE FROM seats WHERE id = ? AND barbershop_id = ?').run(seat.id, shop.id);
      logAudit(req.session!.uid, 'delete_shop_seat', 'seat', seat.id, `${seat.code} ${seat.name}`);
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo borrar la silla: ${(err as Error).message}` });
    }
  });

  router.post('/shop/employees', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }

    const { displayName, roleTitle, branchId, email, phone, bio, yearsExperience, specialties, password } = req.body as {
      displayName?: string;
      roleTitle?: string;
      branchId?: string;
      email?: string;
      phone?: string;
      bio?: string;
      yearsExperience?: number;
      specialties?: string[] | string;
      password?: string;
    };

    if (!displayName || !displayName.trim()) {
      res.status(400).json({ error: 'El nombre del peluquero es obligatorio.' });
      return;
    }

    const targetBranch =
      (branchId &&
        (db.prepare('SELECT id, city, latitude, longitude FROM branches WHERE id = ? AND barbershop_id = ?').get(branchId, shop.id) as
          | { id: string; city: string; latitude: number; longitude: number }
          | undefined)) ||
      (db.prepare('SELECT id, city, latitude, longitude FROM branches WHERE barbershop_id = ? ORDER BY is_primary DESC LIMIT 1').get(shop.id) as
        | { id: string; city: string; latitude: number; longitude: number }
        | undefined);

    if (!targetBranch) {
      res.status(400).json({ error: 'Crea primero una sucursal antes de añadir peluqueros.' });
      return;
    }

    const cleanName = displayName.trim();
    const specList = Array.isArray(specialties)
      ? specialties.map((x) => x.trim()).filter(Boolean)
      : typeof specialties === 'string' && specialties.trim()
      ? specialties.split(',').map((x) => x.trim()).filter(Boolean)
      : ['Degradados', 'Barba'];

    const slugBase = cleanName
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const cleanEmail =
      email && email.trim()
        ? email.trim().toLowerCase()
        : `${slugBase || 'barbero'}.${crypto.randomBytes(2).toString('hex')}@equipo.mybarber.local`;

    try {
      db.exec('BEGIN IMMEDIATE');
      const existingUser = db
        .prepare('SELECT id, role FROM users WHERE email = ?')
        .get(cleanEmail) as { id: string; role: string } | undefined;
      if (existingUser && ['superadmin', 'barbershop_admin'].includes(existingUser.role)) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'Ese correo pertenece a una cuenta administrativa y no puede añadirse como empleado.' });
        return;
      }
      if (existingUser && existingUser.role === 'client') {
        db.prepare("UPDATE users SET role = 'barber' WHERE id = ?").run(existingUser.id);
      }
      let userId = existingUser?.id;
      if (!userId) {
        userId = `usr_${crypto.randomUUID()}`;
        const now = new Date().toISOString();
        const passToHash = password && password.length >= 6 ? password : crypto.randomBytes(24).toString('hex');
        db.prepare(
          `INSERT INTO users (id, email, password_hash, full_name, phone, role, default_city, gdpr_consent_at, created_at)
           VALUES (?, ?, ?, ?, ?, 'barber', ?, ?, ?)`
        ).run(userId, cleanEmail, hashPassword(passToHash), cleanName, (phone || '').trim(), targetBranch.city, now, now);
      }

      let proRow = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(userId) as { id: string } | undefined;
      let proId = proRow?.id;
      if (!proId) {
        proId = `pro_${crypto.randomUUID()}`;
        const slug = `${slugBase || 'barbero'}-${crypto.randomBytes(2).toString('hex')}`;
        db.prepare(
          `INSERT INTO professionals (id, user_id, slug, display_name, bio, years_experience, specialties_json, languages_json, work_mode, is_independent, is_verified, home_service_enabled, home_base_city, home_base_lat, home_base_lng, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, '["Español"]', 'shop', 0, 1, 0, ?, ?, ?, ?)`
        ).run(
          proId,
          userId,
          slug,
          cleanName,
          (bio || `Especialista en ${specList.join(', ')}.`).trim(),
          Number(yearsExperience || 3),
          JSON.stringify(specList),
          targetBranch.city,
          targetBranch.latitude ?? 40.4168,
          targetBranch.longitude ?? -3.7038,
          new Date().toISOString()
        );
        for (let d = 1; d <= 6; d++) {
          db.prepare(
            `INSERT INTO schedules (id, professional_id, branch_id, weekday, start_time, end_time, break_start, break_end)
             VALUES (?, ?, ?, ?, '09:30', '20:30', '14:00', '15:00')`
          ).run(`sch_${crypto.randomUUID()}`, proId, targetBranch.id, d);
        }
      }

      const alreadyEmp = db
        .prepare('SELECT id FROM employees WHERE branch_id = ? AND professional_id = ?')
        .get(targetBranch.id, proId);
      if (alreadyEmp) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'Ese peluquero ya está dado de alta en esa sucursal.' });
        return;
      }

      const empId = `emp_${crypto.randomUUID()}`;
      db.prepare(
        `INSERT INTO employees (id, barbershop_id, branch_id, professional_id, role_title, can_accept_bookings, can_publish_shop_gallery, status)
         VALUES (?, ?, ?, ?, ?, 1, 1, 'active')`
      ).run(empId, shop.id, targetBranch.id, proId, (roleTitle || 'Barbero').trim());

      // Only backfill legacy seats that currently have no assigned barber
      const branchSeats = db
        .prepare('SELECT id, allowed_professional_ids_json FROM seats WHERE branch_id = ? AND barbershop_id = ?')
        .all(targetBranch.id, shop.id) as Array<{ id: string; allowed_professional_ids_json: string }>;
      for (const st of branchSeats) {
        const list = JSON.parse(st.allowed_professional_ids_json || '[]') as string[];
        if (list.length === 0) {
          db.prepare('UPDATE seats SET allowed_professional_ids_json = ? WHERE id = ?').run(JSON.stringify([proId]), st.id);
        }
      }

      logAudit(req.session!.uid, 'add_shop_employee', 'employee', empId, cleanName, { barbershopId: shop.id });
      db.exec('COMMIT');
      res.status(201).json({ id: empId, professionalId: proId });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo agregar al peluquero: ${(err as Error).message}` });
    }
  });

  router.patch('/shop/employees/:id', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const emp = db
      .prepare('SELECT id, professional_id FROM employees WHERE id = ? AND barbershop_id = ?')
      .get(req.params.id, shop.id) as { id: string; professional_id: string } | undefined;
    if (!emp) {
      res.status(404).json({ error: 'Peluquero no encontrado en tu barbería.' });
      return;
    }

    const { displayName, roleTitle, bio, yearsExperience, specialties, branchId, canAcceptBookings, status } = req.body as {
      displayName?: string;
      roleTitle?: string;
      bio?: string;
      yearsExperience?: number;
      specialties?: string[] | string;
      branchId?: string;
      canAcceptBookings?: boolean;
      status?: string;
    };

    if (branchId) {
      const ownsBranch = db
        .prepare('SELECT id FROM branches WHERE id = ? AND barbershop_id = ?')
        .get(branchId, shop.id);
      if (!ownsBranch) {
        res.status(404).json({ error: 'La sucursal indicada no pertenece a tu barbería.' });
        return;
      }
    }

    const specJson = Array.isArray(specialties)
      ? JSON.stringify(specialties)
      : typeof specialties === 'string'
      ? JSON.stringify(specialties.split(',').map((s) => s.trim()).filter(Boolean))
      : null;

    db.prepare(
      `UPDATE employees SET
        role_title = COALESCE(?, role_title),
        branch_id = COALESCE(?, branch_id),
        can_accept_bookings = COALESCE(?, can_accept_bookings),
        status = COALESCE(?, status)
       WHERE id = ? AND barbershop_id = ?`
    ).run(
      roleTitle ? roleTitle.trim() : null,
      branchId || null,
      typeof canAcceptBookings === 'boolean' ? (canAcceptBookings ? 1 : 0) : null,
      status && ['active', 'inactive'].includes(status) ? status : null,
      emp.id,
      shop.id
    );

    if (branchId) {
      db.prepare('UPDATE schedules SET branch_id = ? WHERE professional_id = ?').run(branchId, emp.professional_id);
    }

    db.prepare(
      `UPDATE professionals SET
        display_name = COALESCE(?, display_name),
        bio = COALESCE(?, bio),
        years_experience = COALESCE(?, years_experience),
        specialties_json = COALESCE(?, specialties_json)
       WHERE id = ?`
    ).run(
      displayName ? displayName.trim() : null,
      bio !== undefined ? bio.trim() : null,
      yearsExperience !== undefined ? Number(yearsExperience) : null,
      specJson,
      emp.professional_id
    );

    res.json({ ok: true });
  });

  router.put('/shop/employees/:id/schedules', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const emp = db
      .prepare('SELECT id, professional_id, branch_id FROM employees WHERE id = ? AND barbershop_id = ?')
      .get(req.params.id, shop.id) as { id: string; professional_id: string; branch_id: string } | undefined;
    if (!emp) {
      res.status(404).json({ error: 'Peluquero no encontrado en tu barbería.' });
      return;
    }

    const { days } = req.body as {
      days?: Array<{
        weekday: number;
        enabled: boolean;
        start_time: string;
        end_time: string;
        break_start?: string | null;
        break_end?: string | null;
      }>;
    };
    if (!Array.isArray(days)) {
      res.status(400).json({ error: 'Formato de horario inválido.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare('DELETE FROM schedules WHERE professional_id = ?').run(emp.professional_id);
      const ins = db.prepare(
        `INSERT INTO schedules (id, professional_id, branch_id, weekday, start_time, end_time, break_start, break_end)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const d of days) {
        if (!d.enabled || d.weekday < 0 || d.weekday > 6) continue;
        ins.run(
          `sch_${crypto.randomUUID()}`,
          emp.professional_id,
          emp.branch_id,
          d.weekday,
          d.start_time || '09:30',
          d.end_time || '20:30',
          d.break_start || null,
          d.break_end || null
        );
      }
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `Error al guardar horario: ${(err as Error).message}` });
    }
  });

  router.post(
    '/shop/employees/:id/avatar',
    requireAuth,
    requireRoles('barbershop_admin'),
    upload.single('file'),
    (req: AuthRequest, res) => {
      const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
        | { id: string }
        | undefined;
      if (!shop) {
        res.status(404).json({ error: 'Barbería no encontrada.' });
        return;
      }
      const emp = db
        .prepare('SELECT id, professional_id FROM employees WHERE id = ? AND barbershop_id = ?')
        .get(req.params.id, shop.id) as { id: string; professional_id: string } | undefined;
      if (!emp) {
        res.status(404).json({ error: 'Peluquero no encontrado en tu barbería.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Selecciona una imagen JPG, PNG o WebP.' });
        return;
      }
      const detected = detectRealMediaMime(req.file.buffer);
      if (!detected || detected.mediaType !== 'image') {
        res.status(400).json({ error: 'Solo se permiten imágenes reales JPG, PNG o WebP.' });
        return;
      }
      const filename = `barber_${crypto.randomUUID()}.${detected.ext}`;
      const absTarget = path.resolve(PROFILE_UPLOADS_DIR, path.basename(filename));
      if (!absTarget.startsWith(PROFILE_UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Ruta inválida.' });
        return;
      }
      fs.writeFileSync(absTarget, req.file.buffer);
      const url = `/uploads/profiles/${filename}`;
      db.prepare('UPDATE professionals SET avatar_url = ? WHERE id = ?').run(url, emp.professional_id);
      const pro = db.prepare('SELECT user_id FROM professionals WHERE id = ?').get(emp.professional_id) as
        | { user_id: string }
        | undefined;
      if (pro) {
        db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(url, pro.user_id);
      }
      res.status(201).json({ ok: true, avatarUrl: url });
    }
  );

  router.delete('/shop/employees/:id', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const emp = db
      .prepare('SELECT id, professional_id FROM employees WHERE id = ? AND barbershop_id = ?')
      .get(req.params.id, shop.id) as { id: string; professional_id: string } | undefined;
    if (!emp) {
      res.status(404).json({ error: 'Peluquero no encontrado en tu barbería.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare('DELETE FROM employees WHERE id = ? AND barbershop_id = ?').run(emp.id, shop.id);

      // "Sin persona no hay silla": remove this barber from seats and delete any seat left without a barber
      const shopSeats = db
        .prepare('SELECT id, allowed_professional_ids_json FROM seats WHERE barbershop_id = ?')
        .all(shop.id) as Array<{ id: string; allowed_professional_ids_json: string }>;
      let deletedSeatsCount = 0;
      for (const st of shopSeats) {
        let list: string[] = [];
        try {
          list = JSON.parse(st.allowed_professional_ids_json || '[]') as string[];
        } catch {
          list = [];
        }
        if (list.includes(emp.professional_id)) {
          const remaining = list.filter((pid) => pid !== emp.professional_id);
          if (remaining.length === 0) {
            db.prepare('UPDATE bookings SET seat_id = NULL WHERE seat_id = ? AND barbershop_id = ?').run(st.id, shop.id);
            db.prepare('DELETE FROM seats WHERE id = ? AND barbershop_id = ?').run(st.id, shop.id);
            deletedSeatsCount += 1;
          } else {
            db.prepare('UPDATE seats SET allowed_professional_ids_json = ? WHERE id = ?').run(JSON.stringify(remaining), st.id);
          }
        }
      }

      logAudit(req.session!.uid, 'remove_shop_employee', 'employee', emp.id, null, { deletedSeatsCount });
      db.exec('COMMIT');
      res.json({ ok: true, deletedSeatsCount });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo dar de baja al peluquero: ${(err as Error).message}` });
    }
  });

  router.post('/shop/services', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const { name, category, description, durationMinutes, priceCents } = req.body as {
      name?: string;
      category?: string;
      description?: string;
      durationMinutes?: number;
      priceCents?: number;
    };
    if (!name || !durationMinutes || priceCents === undefined) {
      res.status(400).json({ error: 'Completa nombre, duración y precio.' });
      return;
    }
    const id = `svc_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO services (id, barbershop_id, category, name, description, duration_minutes, price_cents, modality)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'shop')`
    ).run(id, shop.id, category || 'Degradados', name.trim(), description || '', Number(durationMinutes), Number(priceCents));
    res.status(201).json({ id });
  });

  router.patch('/shop/services/:id', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const existingSvc = db
      .prepare('SELECT id FROM services WHERE id = ? AND barbershop_id = ?')
      .get(req.params.id, shop.id);
    if (!existingSvc) {
      res.status(404).json({ error: 'Servicio no encontrado en tu barbería.' });
      return;
    }
    const { name, category, durationMinutes, priceCents, isActive } = req.body as {
      name?: string;
      category?: string;
      durationMinutes?: number;
      priceCents?: number;
      isActive?: boolean;
    };
    if (durationMinutes !== undefined && (!Number.isFinite(Number(durationMinutes)) || Number(durationMinutes) <= 0)) {
      res.status(400).json({ error: 'La duración del servicio debe ser mayor que 0.' });
      return;
    }
    if (priceCents !== undefined && (!Number.isFinite(Number(priceCents)) || Number(priceCents) < 0)) {
      res.status(400).json({ error: 'El precio del servicio no puede ser negativo.' });
      return;
    }
    db.prepare(
      `UPDATE services SET
        name = COALESCE(?, name),
        category = COALESCE(?, category),
        duration_minutes = COALESCE(?, duration_minutes),
        price_cents = COALESCE(?, price_cents),
        is_active = COALESCE(?, is_active)
       WHERE id = ? AND barbershop_id = ?`
    ).run(
      name ? name.trim() : null,
      category || null,
      durationMinutes !== undefined ? Number(durationMinutes) : null,
      priceCents !== undefined ? Number(priceCents) : null,
      typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
      req.params.id,
      shop.id
    );
    res.json({ ok: true });
  });

  router.delete('/shop/services/:id', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const existingSvc = db
      .prepare('SELECT id FROM services WHERE id = ? AND barbershop_id = ?')
      .get(req.params.id, shop.id);
    if (!existingSvc) {
      res.status(404).json({ error: 'Servicio no encontrado en tu barbería.' });
      return;
    }
    const hasBookings = db
      .prepare('SELECT id FROM bookings WHERE service_id = ? LIMIT 1')
      .get(req.params.id);
    if (hasBookings) {
      db.prepare('UPDATE services SET is_active = 0 WHERE id = ? AND barbershop_id = ?').run(req.params.id, shop.id);
    } else {
      db.prepare('DELETE FROM services WHERE id = ? AND barbershop_id = ?').run(req.params.id, shop.id);
    }
    res.json({ ok: true });
  });

  router.post('/shop/direct-booking', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const { clientName, clientPhone, professionalId, serviceId, branchId, dateStr, startTime, clientNotes } = req.body as {
      clientName?: string;
      clientPhone?: string;
      professionalId?: string;
      serviceId?: string;
      branchId?: string;
      dateStr?: string;
      startTime?: string;
      clientNotes?: string;
    };
    if (!clientName || !professionalId || !serviceId || !dateStr || !startTime) {
      res.status(400).json({ error: 'Completa nombre del cliente, peluquero, servicio, fecha y hora.' });
      return;
    }
    const emp = db
      .prepare('SELECT branch_id FROM employees WHERE barbershop_id = ? AND professional_id = ?')
      .get(shop.id, professionalId) as { branch_id: string } | undefined;
    if (!emp) {
      res.status(404).json({ error: 'Peluquero no pertenece a tu barbería.' });
      return;
    }
    const svc = db
      .prepare('SELECT id, name, duration_minutes, price_cents FROM services WHERE id = ? AND barbershop_id = ?')
      .get(serviceId, shop.id) as
      | { id: string; name: string; duration_minutes: number; price_cents: number }
      | undefined;
    if (!svc) {
      res.status(404).json({ error: 'Servicio no pertenece a tu barbería.' });
      return;
    }

    const startDate = new Date(`${dateStr}T${startTime}:00`);
    if (Number.isNaN(startDate.getTime())) {
      res.status(400).json({ error: 'Fecha u hora inválida.' });
      return;
    }
    const endDate = new Date(startDate.getTime() + svc.duration_minutes * 60000);
    const startIso = startDate.toISOString();
    const endIso = endDate.toISOString();
    const targetBranchId = branchId || emp.branch_id;
    const ownsBranch = db.prepare('SELECT id FROM branches WHERE id = ? AND barbershop_id = ?').get(targetBranchId, shop.id);
    if (!ownsBranch) {
      res.status(404).json({ error: 'La sucursal indicada no pertenece a tu barbería.' });
      return;
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const conflict = db
        .prepare(
          `SELECT id FROM bookings
           WHERE professional_id = ? AND status IN ('pending', 'confirmed', 'in_progress')
             AND NOT (ends_at <= ? OR starts_at >= ?)`
        )
        .get(professionalId, startIso, endIso);
      if (conflict) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'Ese peluquero ya tiene una cita solapada en esa hora.' });
        return;
      }

      const freeSeats = db
        .prepare(
          `SELECT id, allowed_professional_ids_json FROM seats
           WHERE branch_id = ? AND barbershop_id = ? AND status = 'active'
             AND id NOT IN (
               SELECT COALESCE(seat_id, '') FROM bookings
               WHERE status IN ('pending', 'confirmed', 'in_progress')
                 AND NOT (ends_at <= ? OR starts_at >= ?)
             )`
        )
        .all(targetBranchId, shop.id, startIso, endIso) as Array<{ id: string; allowed_professional_ids_json: string }>;

      const seat =
        freeSeats.find((s) => {
          try {
            const list = JSON.parse(s.allowed_professional_ids_json || '[]') as string[];
            return list.includes(professionalId);
          } catch {
            return false;
          }
        }) ||
        freeSeats.find((s) => {
          try {
            const list = JSON.parse(s.allowed_professional_ids_json || '[]') as string[];
            return list.length === 0;
          } catch {
            return true;
          }
        });

      // Create or reuse lightweight walk-in client record
      const cleanPhone = (clientPhone || '').trim();
      let clientUser = cleanPhone
        ? (db.prepare("SELECT id FROM users WHERE phone = ? AND role = 'client' LIMIT 1").get(cleanPhone) as
            | { id: string }
            | undefined)
        : undefined;
      if (!clientUser) {
        const cid = `usr_walkin_${crypto.randomUUID()}`;
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO users (id, email, password_hash, full_name, phone, role, gdpr_consent_at, created_at)
           VALUES (?, ?, ?, ?, ?, 'client', ?, ?)`
        ).run(
          cid,
          `walkin.${crypto.randomBytes(4).toString('hex')}@local.mybarber`,
          hashPassword(crypto.randomBytes(16).toString('hex')),
          clientName.trim(),
          cleanPhone,
          now,
          now
        );
        clientUser = { id: cid };
      }

      const bkgId = `bkg_${crypto.randomUUID()}`;
      const code = `MB-${crypto.randomInt(100000, 999999)}`;
      db.prepare(
        `INSERT INTO bookings (
          id, booking_code, client_user_id, barbershop_id, branch_id, professional_id, seat_id, service_id,
          modality, source, status, starts_at, ends_at,
          service_price_cents, travel_fee_cents, discount_cents, total_cents,
          commission_percent, platform_fee_cents, seller_net_cents, payment_mode, payment_status, client_notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'shop', 'shop_direct_agenda', 'confirmed', ?, ?, ?, 0, 0, ?, 0, 0, ?, 'in_shop', 'unpaid', ?, ?)`
      ).run(
        bkgId,
        code,
        clientUser.id,
        shop.id,
        targetBranchId,
        professionalId,
        seat?.id || null,
        svc.id,
        startIso,
        endIso,
        svc.price_cents,
        svc.price_cents,
        svc.price_cents,
        clientNotes || null,
        new Date().toISOString()
      );
      db.exec('COMMIT');
      res.status(201).json({ id: bkgId, bookingCode: code });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo crear la cita directa: ${(err as Error).message}` });
    }
  });

  router.post('/shop/promotions', requireAuth, requireRoles('barbershop_admin'), (req: AuthRequest, res) => {
    const shop = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').get(req.session!.uid) as
      | { id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const { title, discountPercent, couponCode, isLastMinute } = req.body as {
      title?: string;
      discountPercent?: number;
      couponCode?: string;
      isLastMinute?: boolean;
    };
    if (!title || !discountPercent || !couponCode) {
      res.status(400).json({ error: 'Título, descuento y código de cupón obligatorios.' });
      return;
    }
    const id = `promo_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const end = new Date(Date.now() + 30 * 86400000).toISOString();
    try {
      db.prepare(
        `INSERT INTO promotions (id, barbershop_id, title, discount_percent, coupon_code, is_last_minute, starts_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, shop.id, title.trim(), Number(discountPercent), couponCode.trim().toUpperCase(), isLastMinute ? 1 : 0, now, end);
      res.status(201).json({ id });
    } catch {
      res.status(409).json({ error: 'Ese código de cupón ya existe.' });
    }
  });

  router.post('/shop/subscription/change', requireAuth, requireRoles('barbershop_admin'), (_req: AuthRequest, res) => {
    res.status(410).json({ error: 'El apartado de planes de suscripción está deshabilitado actualmente.' });
  });

  router.post('/shop/stripe-connect', requireAuth, requireRoles('barbershop_admin', 'independent_pro'), (_req: AuthRequest, res) => {
    res.status(410).json({ error: 'Los pagos online con tarjeta y Stripe están deshabilitados actualmente. Los cobros se realizan en el establecimiento.' });
  });

  // ---------------- SUPERADMIN GLOBAL PANEL ----------------
  router.get('/superadmin/overview', requireAuth, requireRoles('superadmin'), (_req, res) => {
    const users = db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.phone, u.role, u.is_active, COALESCE(u.approval_status, 'approved') as approval_status, u.loyalty_points, u.created_at,
                u.gdpr_consent_at, u.privacy_policy_version, u.marketing_consent,
                COALESCE(m.enabled, 0) as mfa_enabled
         FROM users u
         LEFT JOIN user_mfa m ON m.user_id = u.id
         ORDER BY u.created_at DESC`
      )
      .all();
    const pendingApprovals = db
      .prepare(
        `SELECT u.id as user_id, u.email, u.full_name, u.phone, u.role, u.default_city,
                COALESCE(u.approval_status, 'approved') as approval_status, u.created_at,
                b.id as shop_id, b.name as shop_name, br.city as shop_city, br.address_line as shop_address,
                p.id as pro_id, p.home_base_city as pro_city
         FROM users u
         LEFT JOIN barbershops b ON b.owner_user_id = u.id
         LEFT JOIN branches br ON br.barbershop_id = b.id AND br.is_primary = 1
         LEFT JOIN professionals p ON p.user_id = u.id
         WHERE COALESCE(u.approval_status, 'approved') = 'pending'
           AND u.role IN ('barbershop_admin', 'independent_pro')
         ORDER BY u.created_at DESC`
      )
      .all();
    const barbershops = db.prepare('SELECT * FROM barbershops ORDER BY created_at DESC').all();
    const professionals = db.prepare('SELECT * FROM professionals ORDER BY created_at DESC').all();
    const plans = db.prepare('SELECT * FROM subscription_plans ORDER BY monthly_price_cents ASC').all();
    const commissions = db
      .prepare(
        `SELECT cr.*, bs.name as barbershop_name
         FROM commission_rules cr
         LEFT JOIN barbershops bs ON cr.scope = 'barbershop' AND cr.target_id = bs.id
         ORDER BY CASE cr.scope WHEN 'global' THEN 0 WHEN 'home_service' THEN 1 ELSE 2 END, cr.label ASC`
      )
      .all();
    const bonuses = db
      .prepare(
        `SELECT b.*, bs.name as barbershop_name, bs.plan_code as current_plan_code
         FROM barbershop_bonuses b
         JOIN barbershops bs ON bs.id = b.barbershop_id
         ORDER BY b.created_at DESC`
      )
      .all();
    const shopBalances = db
      .prepare(
        `SELECT bs.id, bs.name, bs.plan_code, bs.subscription_status, bs.status,
                COUNT(DISTINCT bk.id) as booking_count,
                COALESCE(SUM(CASE WHEN py.status = 'succeeded' AND py.type = 'booking' THEN py.amount_cents ELSE 0 END), 0) as gross_cents,
                COALESCE(SUM(CASE WHEN py.status = 'succeeded' AND py.type = 'booking' THEN py.platform_fee_cents ELSE 0 END), 0) as fee_cents,
                COALESCE(SUM(CASE WHEN py.status = 'succeeded' AND py.type = 'booking' THEN py.seller_net_cents ELSE 0 END), 0) as net_cents,
                COALESCE(SUM(CASE WHEN py.status = 'succeeded' AND py.type = 'subscription' THEN py.amount_cents ELSE 0 END), 0) as sub_paid_cents,
                (SELECT COUNT(*) FROM barbershop_bonuses b WHERE b.barbershop_id = bs.id AND b.is_active = 1) as active_bonuses_count
         FROM barbershops bs
         LEFT JOIN bookings bk ON bk.barbershop_id = bs.id
         LEFT JOIN payments py ON py.barbershop_id = bs.id
         GROUP BY bs.id
         ORDER BY gross_cents DESC, bs.name ASC`
      )
      .all();
    const payments = db
      .prepare(
        `SELECT py.*, bk.booking_code, bs.name as barbershop_name, u.full_name as client_name, u.email as client_email
         FROM payments py
         LEFT JOIN bookings bk ON bk.id = py.booking_id
         LEFT JOIN barbershops bs ON bs.id = py.barbershop_id
         LEFT JOIN users u ON u.id = bk.client_user_id
         ORDER BY py.created_at DESC
         LIMIT 150`
      )
      .all();
    const reports = db
      .prepare(
        `SELECT mr.*, u.full_name as reporter_name
         FROM media_reports mr LEFT JOIN users u ON u.id = mr.reporter_user_id
         ORDER BY mr.created_at DESC`
      )
      .all();
    const auditLogs = db
      .prepare(
        `SELECT al.*, u.email as actor_email
         FROM audit_logs al LEFT JOIN users u ON u.id = al.actor_user_id
         ORDER BY al.created_at DESC LIMIT 50`
      )
      .all();
    const smtpRaw = db
      .prepare('SELECT host, port, username, encrypted_password, encryption, from_address, from_name, updated_at FROM smtp_settings WHERE id = 1')
      .get() as
      | {
          host: string;
          port: number;
          username: string;
          encrypted_password: string;
          encryption: string;
          from_address: string;
          from_name: string;
          updated_at: string;
        }
      | undefined;
    const smtp = smtpRaw
      ? {
          host: smtpRaw.host,
          port: smtpRaw.port,
          username: smtpRaw.username,
          hasPassword: Boolean(smtpRaw.encrypted_password),
          encryption: smtpRaw.encryption,
          from_address: smtpRaw.from_address,
          from_name: smtpRaw.from_name,
          updated_at: smtpRaw.updated_at,
        }
      : null;
    const emailTemplates = db.prepare('SELECT code, name, subject, body, updated_at FROM email_templates ORDER BY code ASC').all();

    const finance = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount_cents ELSE 0 END), 0) as total_volume_cents,
          COALESCE(SUM(CASE WHEN status = 'succeeded' AND type = 'subscription' THEN amount_cents ELSE 0 END), 0) as subscription_revenue_cents,
          COALESCE(SUM(CASE WHEN status = 'succeeded' AND type = 'booking' THEN platform_fee_cents ELSE 0 END), 0) as commission_revenue_cents,
          COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount_cents ELSE 0 END), 0) as refunded_cents
         FROM payments`
      )
      .get();

    const bookingKpis = db
      .prepare(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
                SUM(CASE WHEN status = 'canceled' THEN 1 ELSE 0 END) as canceled,
                SUM(CASE WHEN modality = 'home' THEN 1 ELSE 0 END) as home_services
         FROM bookings`
      )
      .get();

    const platformSettings = getPlatformConfig();
    const envStatus = [
      { key: 'NODE_ENV', configured: true, displayValue: process.env.NODE_ENV || 'development', scope: 'Servidor Ubuntu' },
      { key: 'PORT', configured: true, displayValue: String(process.env.PORT || '3000'), scope: 'Backend interno' },
      { key: 'PUBLIC_HTTPS_PORT', configured: true, displayValue: String(platformSettings.public_https_port || PUBLIC_HTTPS_PORT), scope: 'Nginx HTTPS LAN' },
      { key: 'SESSION_SECRET', configured: Boolean(process.env.SESSION_SECRET), displayValue: process.env.SESSION_SECRET ? 'Configurado' : 'Temporal (definir en Secrets/.env)', scope: 'Secrets / .env' },
      { key: 'SUPERADMIN_PASSCODE', configured: Boolean(process.env.SUPERADMIN_PASSCODE), displayValue: process.env.SUPERADMIN_PASSCODE ? 'Activo' : 'No definido (usando clave en BD)', scope: 'Secrets / .env' },
      { key: 'STRIPE_SECRET_KEY', configured: Boolean(process.env.STRIPE_SECRET_KEY), displayValue: process.env.STRIPE_SECRET_KEY ? 'Conectado' : 'Sin configurar (opcional)', scope: 'Secrets / .env' },
      { key: 'STRIPE_WEBHOOK_SECRET', configured: Boolean(process.env.STRIPE_WEBHOOK_SECRET), displayValue: process.env.STRIPE_WEBHOOK_SECRET ? 'Conectado' : 'Sin configurar (opcional)', scope: 'Secrets / .env' },
      { key: 'DATABASE_URL', configured: Boolean(process.env.DATABASE_URL), displayValue: process.env.DATABASE_URL ? 'PostgreSQL' : 'SQLite local (data/mybarber.db)', scope: 'Servidor Ubuntu' },
    ];

    const nowInv = new Date().toISOString();
    db.prepare(`UPDATE platform_invitations SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?`).run(nowInv);
    const inviteBaseUrl = resolveInviteBaseUrl();
    const invitationsRaw = db
      .prepare(
        `SELECT id, token, email, role, custom_message, status, email_sent, email_error, expires_at, accepted_at, created_at
         FROM platform_invitations
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .all() as Array<{
      id: string;
      token: string;
      email: string;
      role: string;
      custom_message: string;
      status: string;
      email_sent: number;
      email_error: string;
      expires_at: string;
      accepted_at: string | null;
      created_at: string;
    }>;
    const invitations = invitationsRaw.map((inv) => ({
      id: inv.id,
      email: inv.email,
      role: inv.role,
      custom_message: inv.custom_message,
      status: inv.status,
      email_sent: inv.email_sent,
      email_error: inv.email_error,
      expires_at: inv.expires_at,
      accepted_at: inv.accepted_at,
      created_at: inv.created_at,
      invite_path: inv.status === 'pending' ? `/?invite=${encodeURIComponent(inv.token)}` : null,
      invite_url: inv.status === 'pending' ? `${inviteBaseUrl}/?invite=${encodeURIComponent(inv.token)}` : null,
    }));

    const gdprConsentLogs = db
      .prepare(
        `SELECT id, user_id, subject_email, consent_type, granted, policy_version, created_at
         FROM gdpr_consent_logs
         ORDER BY created_at DESC
         LIMIT 60`
      )
      .all();
    const activePrivacyVer = platformSettings.privacy_policy_version || CURRENT_PRIVACY_VERSION;
    const gdprStats = {
      totalUsers: users.length,
      consentedUsers: users.filter((u: Record<string, unknown>) => Boolean(u.gdpr_consent_at)).length,
      currentPolicyUsers: users.filter((u: Record<string, unknown>) => u.privacy_policy_version === activePrivacyVer).length,
      marketingOptInUsers: users.filter((u: Record<string, unknown>) => Number(u.marketing_consent) === 1).length,
      erasureCount: (db.prepare(`SELECT COUNT(*) as c FROM audit_logs WHERE action = 'gdpr_erasure'`).get() as { c: number }).c,
    };

    res.json({
      serverDomain: platformSettings.server_domain || SERVER_DOMAIN,
      finance,
      bookingKpis,
      users,
      pendingApprovals,
      barbershops,
      professionals,
      plans,
      commissions,
      bonuses,
      shopBalances,
      payments,
      reports,
      auditLogs,
      gdprConsentLogs,
      gdprStats,
      invitations,
      smtp,
      emailTemplates,
      platformSettings,
      envStatus,
      backupInventory: getBackupInventory(),
    });
  });

  function deleteBarbershopCascade(shopId: string) {
    const bookingSubquery = `SELECT id FROM bookings WHERE barbershop_id = ? OR branch_id IN (SELECT id FROM branches WHERE barbershop_id = ?) OR seat_id IN (SELECT id FROM seats WHERE barbershop_id = ?) OR service_id IN (SELECT id FROM services WHERE barbershop_id = ?)`;
    db.prepare(`DELETE FROM payments WHERE barbershop_id = ? OR booking_id IN (${bookingSubquery})`).run(
      shopId,
      shopId,
      shopId,
      shopId,
      shopId
    );
    db.prepare(`DELETE FROM reviews WHERE barbershop_id = ? OR booking_id IN (${bookingSubquery})`).run(
      shopId,
      shopId,
      shopId,
      shopId,
      shopId
    );
    db.prepare(
      `DELETE FROM waitlist_entries WHERE barbershop_id = ? OR service_id IN (SELECT id FROM services WHERE barbershop_id = ?)`
    ).run(shopId, shopId);
    db.prepare(`DELETE FROM bookings WHERE id IN (${bookingSubquery})`).run(shopId, shopId, shopId, shopId);
    db.prepare(`DELETE FROM portfolio_items WHERE barbershop_id = ?`).run(shopId);
    db.prepare(`DELETE FROM favorites WHERE target_type = 'barbershop' AND target_id = ?`).run(shopId);
    db.prepare(`DELETE FROM commission_rules WHERE scope = 'barbershop' AND target_id = ?`).run(shopId);
    db.prepare(`DELETE FROM barbershops WHERE id = ?`).run(shopId);
  }

  function deleteProfessionalCascade(proId: string) {
    const bookingSubquery = `SELECT id FROM bookings WHERE professional_id = ? OR service_id IN (SELECT id FROM services WHERE professional_id = ?)`;
    db.prepare(`DELETE FROM payments WHERE booking_id IN (${bookingSubquery})`).run(proId, proId);
    db.prepare(`DELETE FROM reviews WHERE professional_id = ? OR booking_id IN (${bookingSubquery})`).run(proId, proId, proId);
    db.prepare(
      `DELETE FROM waitlist_entries WHERE professional_id = ? OR service_id IN (SELECT id FROM services WHERE professional_id = ?)`
    ).run(proId, proId);
    db.prepare(`DELETE FROM bookings WHERE id IN (${bookingSubquery})`).run(proId, proId);
    db.prepare(`DELETE FROM favorites WHERE target_type = 'professional' AND target_id = ?`).run(proId);
    db.prepare(`DELETE FROM professionals WHERE id = ?`).run(proId);
  }

  router.post('/superadmin/payments/:id/refund', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const pay = db
      .prepare('SELECT id, booking_id, amount_cents, status FROM payments WHERE id = ?')
      .get(req.params.id) as { id: string; booking_id: string | null; amount_cents: number; status: string } | undefined;
    if (!pay) {
      res.status(404).json({ error: 'Pago no encontrado.' });
      return;
    }
    if (pay.status === 'refunded') {
      res.status(409).json({ error: 'Este pago ya fue reembolsado anteriormente.' });
      return;
    }
    const { reason } = (req.body || {}) as { reason?: string };
    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare("UPDATE payments SET status = 'refunded' WHERE id = ?").run(pay.id);
      if (pay.booking_id) {
        db.prepare("UPDATE bookings SET payment_status = 'refunded', status = 'refunded' WHERE id = ?").run(pay.booking_id);
      }
      logAudit(req.session!.uid, 'refund_payment', 'payment', pay.id, (reason || 'Reembolso administrativo').trim(), {
        amountCents: pay.amount_cents,
        bookingId: pay.booking_id,
      });
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo reembolsar el pago: ${(err as Error).message}` });
    }
  });

  router.post('/superadmin/users/:id/reset-mfa', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const target = db.prepare('SELECT id, email FROM users WHERE id = ?').get(req.params.id) as
      | { id: string; email: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    db.prepare('DELETE FROM user_mfa WHERE user_id = ?').run(target.id);
    logAudit(req.session!.uid, 'admin_reset_mfa', 'user', target.id, `Reinicio MFA (${target.email})`);
    res.json({ ok: true });
  });

  router.patch('/superadmin/barbershops/:id/status', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const { status } = req.body as { status?: string };
    if (!status || !['active', 'suspended'].includes(status)) {
      res.status(400).json({ error: 'Estado inválido.' });
      return;
    }
    const existing = db.prepare('SELECT id, name FROM barbershops WHERE id = ?').get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Comercio no encontrado.' });
      return;
    }
    db.prepare('UPDATE barbershops SET status = ? WHERE id = ?').run(status, req.params.id);
    logAudit(req.session!.uid, `barbershop_${status}`, 'barbershop', req.params.id, `Estado cambiado a ${status} (${existing.name})`);
    res.json({ ok: true });
  });

  router.delete('/superadmin/barbershops/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const existing = db.prepare('SELECT id, name FROM barbershops WHERE id = ?').get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Comercio no encontrado.' });
      return;
    }
    try {
      db.exec('BEGIN IMMEDIATE');
      deleteBarbershopCascade(existing.id);
      logAudit(req.session!.uid, 'delete_barbershop', 'barbershop', existing.id, `Eliminación directa (${existing.name})`);
      db.exec('COMMIT');
      res.json({ ok: true, deletedId: existing.id });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo eliminar la barbería: ${(err as Error).message}` });
    }
  });

  router.patch('/superadmin/professionals/:id/verify', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const { isVerified } = req.body as { isVerified?: boolean };
    db.prepare('UPDATE professionals SET is_verified = ? WHERE id = ?').run(isVerified ? 1 : 0, req.params.id);
    logAudit(req.session!.uid, 'verify_professional', 'professional', req.params.id, null, { isVerified });
    res.json({ ok: true });
  });

  router.delete('/superadmin/professionals/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const existing = db.prepare('SELECT id, display_name FROM professionals WHERE id = ?').get(req.params.id) as
      | { id: string; display_name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Profesional no encontrado.' });
      return;
    }
    try {
      db.exec('BEGIN IMMEDIATE');
      deleteProfessionalCascade(existing.id);
      logAudit(req.session!.uid, 'delete_professional', 'professional', existing.id, `Eliminación directa (${existing.display_name})`);
      db.exec('COMMIT');
      res.json({ ok: true, deletedId: existing.id });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo eliminar el profesional: ${(err as Error).message}` });
    }
  });

  router.patch('/superadmin/users/:id/status', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const { isActive } = req.body as { isActive?: boolean };
    if (typeof isActive !== 'boolean') {
      res.status(400).json({ error: 'Estado booleano isActive requerido.' });
      return;
    }
    const target = db.prepare('SELECT id, email, role FROM users WHERE id = ?').get(req.params.id) as
      | { id: string; email: string; role: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    if (target.id === req.session!.uid || target.role === 'superadmin') {
      res.status(403).json({ error: 'No puedes suspender tu propia cuenta ni otro Superadministrador.' });
      return;
    }
    db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, target.id);
    logAudit(req.session!.uid, isActive ? 'user_reactivated' : 'user_suspended', 'user', target.id, `${target.email}`);
    res.json({ ok: true });
  });

  router.delete('/superadmin/users/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const target = db.prepare('SELECT id, email, role, full_name FROM users WHERE id = ?').get(req.params.id) as
      | { id: string; email: string; role: string; full_name: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    if (target.id === req.session!.uid || target.role === 'superadmin') {
      res.status(403).json({ error: 'No puedes eliminar la cuenta Superadministrador activa.' });
      return;
    }
    try {
      db.exec('BEGIN IMMEDIATE');
      const ownedShops = db.prepare('SELECT id FROM barbershops WHERE owner_user_id = ?').all(target.id) as Array<{ id: string }>;
      for (const s of ownedShops) {
        deleteBarbershopCascade(s.id);
      }
      const pro = db.prepare('SELECT id FROM professionals WHERE user_id = ?').get(target.id) as { id: string } | undefined;
      if (pro) {
        deleteProfessionalCascade(pro.id);
      }
      db.prepare(`DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE client_user_id = ?)`).run(target.id);
      db.prepare(`DELETE FROM reviews WHERE client_user_id = ? OR booking_id IN (SELECT id FROM bookings WHERE client_user_id = ?)`).run(target.id, target.id);
      db.prepare(`DELETE FROM waitlist_entries WHERE client_user_id = ?`).run(target.id);
      db.prepare(`DELETE FROM bookings WHERE client_user_id = ?`).run(target.id);
      db.prepare(`UPDATE media_reports SET reporter_user_id = NULL WHERE reporter_user_id = ?`).run(target.id);
      db.prepare(`DELETE FROM users WHERE id = ?`).run(target.id);
      logAudit(req.session!.uid, 'delete_user', 'user', target.id, `Eliminación directa (${target.email})`);
      db.exec('COMMIT');
      res.json({ ok: true, deletedId: target.id });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo eliminar el usuario: ${(err as Error).message}` });
    }
  });

  router.post('/superadmin/commissions', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const { scope, targetId, label, newClientPercent, recurringClientPercent, directAgendaPercent } = req.body as {
      scope?: string;
      targetId?: string;
      label?: string;
      newClientPercent?: number;
      recurringClientPercent?: number;
      directAgendaPercent?: number;
    };
    if (scope !== 'barbershop' || !targetId) {
      res.status(400).json({ error: 'Selecciona una barbería válida para crear una comisión personalizada.' });
      return;
    }
    const shop = db.prepare('SELECT id, name FROM barbershops WHERE id = ?').get(targetId) as
      | { id: string; name: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }
    const clampPct = (v: unknown, def: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 100) / 100)) : def;
    };
    const nPct = clampPct(newClientPercent, 8);
    const rPct = clampPct(recurringClientPercent, 3);
    const dPct = clampPct(directAgendaPercent, 0);
    const cleanLabel = (label || `Tarifa especial · ${shop.name}`).trim();

    const existing = db
      .prepare("SELECT id FROM commission_rules WHERE scope = 'barbershop' AND target_id = ?")
      .get(shop.id) as { id: string } | undefined;
    if (existing) {
      db.prepare(
        `UPDATE commission_rules SET label = ?, new_client_percent = ?, recurring_client_percent = ?, direct_agenda_percent = ?, is_active = 1 WHERE id = ?`
      ).run(cleanLabel, nPct, rPct, dPct, existing.id);
      logAudit(req.session!.uid, 'upsert_commission', 'commission_rule', existing.id, shop.name, { nPct, rPct });
      res.json({ id: existing.id, updated: true });
      return;
    }

    const id = `comm_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO commission_rules (id, scope, target_id, label, new_client_percent, recurring_client_percent, direct_agenda_percent, is_active)
       VALUES (?, 'barbershop', ?, ?, ?, ?, ?, 1)`
    ).run(id, shop.id, cleanLabel, nPct, rPct, dPct);
    logAudit(req.session!.uid, 'create_commission', 'commission_rule', id, shop.name, { nPct, rPct });
    res.status(201).json({ id });
  });

  router.patch('/superadmin/commissions/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const existing = db.prepare('SELECT * FROM commission_rules WHERE id = ?').get(req.params.id) as
      | { id: string; label: string; new_client_percent: number; recurring_client_percent: number; direct_agenda_percent: number; is_active: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Regla de comisión no encontrada.' });
      return;
    }
    const { label, newClientPercent, recurringClientPercent, directAgendaPercent, isActive } = req.body as {
      label?: string;
      newClientPercent?: number;
      recurringClientPercent?: number;
      directAgendaPercent?: number;
      isActive?: boolean;
    };
    const clampPct = (v: unknown, def: number) => {
      if (v === undefined) return def;
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 100) / 100)) : def;
    };
    const nPct = clampPct(newClientPercent, existing.new_client_percent);
    const rPct = clampPct(recurringClientPercent, existing.recurring_client_percent);
    const dPct = clampPct(directAgendaPercent, existing.direct_agenda_percent);

    db.prepare(
      `UPDATE commission_rules SET label = ?, new_client_percent = ?, recurring_client_percent = ?, direct_agenda_percent = ?, is_active = ? WHERE id = ?`
    ).run(
      label ? label.trim() : existing.label,
      nPct,
      rPct,
      dPct,
      typeof isActive === 'boolean' ? (isActive ? 1 : 0) : existing.is_active,
      req.params.id
    );
    logAudit(req.session!.uid, 'update_commission', 'commission_rule', req.params.id, null, {
      newClientPercent: nPct,
      recurringClientPercent: rPct,
    });
    res.json({ ok: true });
  });

  router.delete('/superadmin/commissions/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    if (req.params.id === 'comm_global' || req.params.id === 'comm_home') {
      res.status(400).json({ error: 'Las reglas base globales no pueden eliminarse, pero sí editarse.' });
      return;
    }
    const info = db.prepare('DELETE FROM commission_rules WHERE id = ?').run(req.params.id);
    if (!info.changes) {
      res.status(404).json({ error: 'Regla de comisión no encontrada.' });
      return;
    }
    logAudit(req.session!.uid, 'delete_commission', 'commission_rule', req.params.id);
    res.json({ ok: true });
  });

  router.post('/superadmin/plans', requireAuth, requireRoles('superadmin'), (_req: AuthRequest, res) => {
    res.status(410).json({ error: 'El apartado de planes está deshabilitado actualmente.' });
  });

  router.patch('/superadmin/plans/:id', requireAuth, requireRoles('superadmin'), (_req: AuthRequest, res) => {
    res.status(410).json({ error: 'El apartado de planes está deshabilitado actualmente.' });
  });

  router.patch('/superadmin/barbershops/:id/plan', requireAuth, requireRoles('superadmin'), (_req: AuthRequest, res) => {
    res.status(410).json({ error: 'El apartado de planes está deshabilitado actualmente.' });
  });

  router.post('/superadmin/onboarding', requireAuth, requireRoles('superadmin'), async (req: AuthRequest, res) => {
    const {
      accountType,
      fullName,
      email,
      password,
      phone,
      city,
      shopName,
      addressLine,
      postalCode,
      acceptedPaymentMethods,
    } = req.body as {
      accountType?: string;
      fullName?: string;
      email?: string;
      password?: string;
      phone?: string;
      city?: string;
      shopName?: string;
      addressLine?: string;
      postalCode?: string;
      acceptedPaymentMethods?: unknown;
    };

    if (accountType !== 'barbershop_admin' && accountType !== 'independent_pro') {
      res.status(400).json({ error: 'Tipo de alta inválido: elige barbería o peluquero a domicilio.' });
      return;
    }
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (fullName || '').trim();
    const cleanPhone = (phone || '').trim();
    const cleanCity = (city || 'Madrid').trim();

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || !cleanName || !password || password.length < 6) {
      res.status(400).json({ error: 'Completa nombre, email válido y contraseña (mínimo 6 caracteres).' });
      return;
    }
    if (cleanPhone.replace(/[^0-9]/g, '').length < 6) {
      res.status(400).json({ error: 'El teléfono de contacto es obligatorio.' });
      return;
    }
    if (accountType === 'barbershop_admin' && (!shopName?.trim() || !addressLine?.trim())) {
      res.status(400).json({ error: 'Para dar de alta una barbería indica el nombre del local y su dirección.' });
      return;
    }

    const dup = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (dup) {
      res.status(409).json({ error: 'Ya existe una cuenta registrada con ese correo electrónico.' });
      return;
    }

    const methodsList = normalizePaymentMethodsInput(acceptedPaymentMethods);
    const finalMethods: PaymentMethodCode[] =
      methodsList && methodsList.length > 0 ? methodsList : ['cash', 'card', 'bizum'];
    const methodsJson = JSON.stringify(finalMethods);

    const userId = `usr_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    let createdShopId: string | null = null;
    let createdProId: string | null = null;
    let createdShopName = '';

    const onboardGeo = await geocodeAddressWithFallback({
      addressLine: accountType === 'barbershop_admin' ? addressLine!.trim() : undefined,
      city: cleanCity,
      postalCode: accountType === 'barbershop_admin' ? (postalCode || '').trim() : undefined,
    });

    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare(
        `INSERT INTO users (id, email, password_hash, full_name, phone, role, is_active, approval_status, default_city, gdpr_consent_at, terms_accepted_at, privacy_policy_version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 'approved', ?, ?, ?, ?, ?)`
      ).run(userId, cleanEmail, hashPassword(password), cleanName, cleanPhone, accountType, cleanCity, now, now, CURRENT_PRIVACY_VERSION, now);
      recordGdprConsent({
        userId,
        email: cleanEmail,
        consentType: 'privacy_terms',
        granted: true,
        policyVersion: CURRENT_PRIVACY_VERSION,
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
      });

      if (accountType === 'barbershop_admin') {
        createdShopName = shopName!.trim();
        const slug =
          createdShopName
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') +
          '-' +
          crypto.randomBytes(2).toString('hex');
        createdShopId = `shop_${crypto.randomUUID()}`;
        const branchId = `br_${crypto.randomUUID()}`;
        db.prepare(
          `INSERT INTO barbershops (id, owner_user_id, slug, name, description, phone, email, plan_code, subscription_status, accepted_payment_methods_json, approval_status, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'free', 'active', ?, 'approved', 'active', ?)`
        ).run(
          createdShopId,
          userId,
          slug,
          createdShopName,
          'Barbería dada de alta en MYBARBER con pago presencial en el establecimiento.',
          cleanPhone,
          cleanEmail,
          methodsJson,
          now
        );
        const hours = JSON.stringify({
          mon: '09:30-20:30', tue: '09:30-20:30', wed: '09:30-20:30',
          thu: '09:30-20:30', fri: '09:30-20:30', sat: '10:00-19:00', sun: 'closed',
        });
        db.prepare(
          `INSERT INTO branches (id, barbershop_id, name, address_line, city, postal_code, latitude, longitude, phone, opening_hours_json, is_primary)
           VALUES (?, ?, 'Sede Principal', ?, ?, ?, ?, ?, ?, ?, 1)`
        ).run(branchId, createdShopId, addressLine!.trim(), cleanCity, (postalCode || '28001').trim(), onboardGeo.lat, onboardGeo.lng, cleanPhone, hours);
      } else {
        createdProId = `pro_${crypto.randomUUID()}`;
        const slug =
          cleanName
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') +
          '-' +
          crypto.randomBytes(2).toString('hex');
        db.prepare(
          `INSERT INTO professionals (id, user_id, slug, display_name, bio, specialties_json, languages_json, work_mode, is_independent, is_verified, home_service_enabled, home_base_city, home_base_lat, home_base_lng, accepted_payment_methods_json, approval_status, created_at)
           VALUES (?, ?, ?, ?, ?, '["Degradados","Barba"]', '["Español"]', 'home', 1, 1, 1, ?, ?, ?, ?, 'approved', ?)`
        ).run(
          createdProId,
          userId,
          slug,
          cleanName,
          'Peluquero profesional a domicilio dado de alta en MYBARBER.',
          cleanCity,
          onboardGeo.lat,
          onboardGeo.lng,
          methodsJson,
          now
        );
        for (let d = 1; d <= 6; d++) {
          db.prepare(
            `INSERT INTO schedules (id, professional_id, weekday, start_time, end_time, break_start, break_end)
             VALUES (?, ?, ?, '10:00', '20:00', '14:00', '15:00')`
          ).run(`sch_${crypto.randomUUID()}`, createdProId, d);
        }
      }

      notifyUser(userId, 'welcome', 'Alta activada en MYBARBER', 'Tu cuenta profesional ha sido dada de alta y aprobada por el administrador.');
      logAudit(req.session!.uid, 'admin_onboard_business', 'user', userId, `${accountType}: ${cleanEmail}`, {
        shopId: createdShopId,
        proId: createdProId,
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo crear el alta remota: ${(err as Error).message}` });
      return;
    }

    const mailResult = await trySendApprovalStatusEmail({
      toEmail: cleanEmail,
      fullName: cleanName,
      role: accountType,
      status: 'approved_onboarding',
      shopName: createdShopName || undefined,
    });

    res.status(201).json({
      ok: true,
      userId,
      shopId: createdShopId,
      proId: createdProId,
      emailSent: mailResult.sent,
    });
  });

  router.post('/superadmin/approvals/:userId/approve', requireAuth, requireRoles('superadmin'), async (req: AuthRequest, res) => {
    const target = db
      .prepare('SELECT id, email, full_name, role, approval_status FROM users WHERE id = ?')
      .get(req.params.userId) as
      | { id: string; email: string; full_name: string; role: string; approval_status?: string }
      | undefined;

    if (!target || !['barbershop_admin', 'independent_pro'].includes(target.role)) {
      res.status(404).json({ error: 'Solicitud de barbería o peluquero no encontrada.' });
      return;
    }

    const shop = db.prepare('SELECT id, name FROM barbershops WHERE owner_user_id = ?').get(target.id) as
      | { id: string; name: string }
      | undefined;

    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare(`UPDATE users SET is_active = 1, approval_status = 'approved' WHERE id = ?`).run(target.id);
      if (target.role === 'barbershop_admin') {
        db.prepare(`UPDATE barbershops SET approval_status = 'approved', status = 'active' WHERE owner_user_id = ?`).run(target.id);
      } else {
        db.prepare(`UPDATE professionals SET approval_status = 'approved', is_verified = 1 WHERE user_id = ?`).run(target.id);
      }
      notifyUser(target.id, 'approval_approved', 'Acceso aprobado en MYBARBER', 'El administrador ha aprobado tu cuenta. Ya puedes iniciar sesión.');
      logAudit(req.session!.uid, 'approve_business_access', 'user', target.id, `${target.email} (${target.role})`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo aprobar la solicitud: ${(err as Error).message}` });
      return;
    }

    const mailResult = await trySendApprovalStatusEmail({
      toEmail: target.email,
      fullName: target.full_name,
      role: target.role,
      status: 'approved',
      shopName: shop?.name,
    });

    res.json({ ok: true, emailSent: mailResult.sent, emailError: mailResult.error });
  });

  router.post('/superadmin/approvals/:userId/reject', requireAuth, requireRoles('superadmin'), async (req: AuthRequest, res) => {
    const target = db
      .prepare('SELECT id, email, full_name, role FROM users WHERE id = ?')
      .get(req.params.userId) as
      | { id: string; email: string; full_name: string; role: string }
      | undefined;

    if (!target || !['barbershop_admin', 'independent_pro'].includes(target.role)) {
      res.status(404).json({ error: 'Solicitud no encontrada.' });
      return;
    }

    const { reason } = (req.body || {}) as { reason?: string };
    const cleanReason = (reason || '').trim();
    const shop = db.prepare('SELECT id, name FROM barbershops WHERE owner_user_id = ?').get(target.id) as
      | { id: string; name: string }
      | undefined;

    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare(`UPDATE users SET is_active = 0, approval_status = 'rejected' WHERE id = ?`).run(target.id);
      if (target.role === 'barbershop_admin') {
        db.prepare(`UPDATE barbershops SET approval_status = 'rejected' WHERE owner_user_id = ?`).run(target.id);
      } else {
        db.prepare(`UPDATE professionals SET approval_status = 'rejected' WHERE user_id = ?`).run(target.id);
      }
      logAudit(req.session!.uid, 'reject_business_access', 'user', target.id, cleanReason || target.email);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: `No se pudo rechazar la solicitud: ${(err as Error).message}` });
      return;
    }

    const mailResult = await trySendApprovalStatusEmail({
      toEmail: target.email,
      fullName: target.full_name,
      role: target.role,
      status: 'rejected',
      shopName: shop?.name,
      reason: cleanReason,
    });

    res.json({ ok: true, emailSent: mailResult.sent });
  });

  router.post('/superadmin/bonuses', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const {
      barbershopId,
      bonusType,
      title,
      discountPercent,
      creditCents,
      notes,
      expiresAt,
    } = req.body as {
      barbershopId?: string;
      bonusType?: string;
      title?: string;
      discountPercent?: number;
      creditCents?: number;
      notes?: string;
      expiresAt?: string;
    };

    if (!barbershopId || !title?.trim() || !['commission_discount', 'fee_credit'].includes(bonusType || '')) {
      res.status(400).json({ error: 'Selecciona barbería, tipo de bonificación (descuento de comisión o saldo) y título.' });
      return;
    }
    const shop = db.prepare('SELECT id, name, owner_user_id FROM barbershops WHERE id = ?').get(barbershopId) as
      | { id: string; name: string; owner_user_id: string }
      | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Barbería no encontrada.' });
      return;
    }

    const cleanPct = bonusType === 'commission_discount' ? Math.min(100, Math.max(1, Number(discountPercent || 0))) : 0;
    const cleanCredit = bonusType === 'fee_credit' ? Math.max(100, Math.round(Number(creditCents || 0))) : 0;

    const id = `bon_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const exp = expiresAt && expiresAt.trim() ? expiresAt.trim() : null;

    db.prepare(
      `INSERT INTO barbershop_bonuses (
        id, barbershop_id, bonus_type, title, discount_percent, credit_cents, remaining_credit_cents,
        bonus_months, target_plan_code, notes, expires_at, is_active, granted_by_user_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, 1, ?, ?)`
    ).run(
      id,
      shop.id,
      String(bonusType),
      title.trim(),
      cleanPct,
      cleanCredit,
      cleanCredit,
      (notes || '').trim(),
      exp,
      req.session!.uid,
      now
    );

    notifyUser(
      shop.owner_user_id,
      'barbershop_bonus_granted',
      `Nueva bonificación: ${title.trim()}`,
      `Se ha concedido una bonificación activa a ${shop.name}. Consúltala en Pagos y Bonos.`
    );
    logAudit(req.session!.uid, 'grant_barbershop_bonus', 'barbershop_bonus', id, `${shop.name}: ${title.trim()}`);
    res.status(201).json({ id });
  });

  router.patch('/superadmin/bonuses/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const existing = db.prepare('SELECT id, is_active FROM barbershop_bonuses WHERE id = ?').get(req.params.id) as
      | { id: string; is_active: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Bonificación no encontrada.' });
      return;
    }
    const { isActive } = req.body as { isActive?: boolean };
    if (typeof isActive !== 'boolean') {
      res.status(400).json({ error: 'Estado isActive requerido.' });
      return;
    }
    db.prepare('UPDATE barbershop_bonuses SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, existing.id);
    logAudit(req.session!.uid, isActive ? 'activate_bonus' : 'pause_bonus', 'barbershop_bonus', existing.id);
    res.json({ ok: true });
  });

  router.delete('/superadmin/bonuses/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const info = db.prepare('DELETE FROM barbershop_bonuses WHERE id = ?').run(req.params.id);
    if (!info.changes) {
      res.status(404).json({ error: 'Bonificación no encontrada.' });
      return;
    }
    logAudit(req.session!.uid, 'delete_bonus', 'barbershop_bonus', req.params.id);
    res.json({ ok: true });
  });

  router.patch('/superadmin/reports/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const { action } = req.body as { action?: 'hide_target' | 'dismiss' };
    const report = db.prepare('SELECT * FROM media_reports WHERE id = ?').get(req.params.id) as
      | { id: string; target_type: string; target_id: string }
      | undefined;
    if (!report) {
      res.status(404).json({ error: 'Denuncia no encontrada.' });
      return;
    }
    if (action === 'hide_target') {
      if (report.target_type === 'portfolio') {
        db.prepare("UPDATE portfolio_items SET moderation_status = 'hidden' WHERE id = ?").run(report.target_id);
      } else if (report.target_type === 'review') {
        db.prepare("UPDATE reviews SET moderation_status = 'hidden' WHERE id = ?").run(report.target_id);
      }
      db.prepare("UPDATE media_reports SET status = 'resolved' WHERE id = ?").run(report.id);
    } else {
      db.prepare("UPDATE media_reports SET status = 'dismissed' WHERE id = ?").run(report.id);
    }
    logAudit(req.session!.uid, `moderation_${action}`, report.target_type, report.target_id);
    res.json({ ok: true });
  });

  router.put('/superadmin/platform-settings', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const {
      serverDomain,
      publicHttpsPort,
      appUrl,
      adminDomain,
      adminEmail,
      defaultTimezone,
      defaultCurrency,
      storageDriver,
      reservationHoldMinutes,
      legalControllerName,
      legalTaxId,
      legalAddress,
      legalDpoEmail,
      legalRetentionMonths,
      privacyPolicyVersion,
      googleSiteVerification,
    } = req.body as {
      serverDomain?: string;
      publicHttpsPort?: number | string;
      appUrl?: string;
      adminDomain?: string;
      adminEmail?: string;
      defaultTimezone?: string;
      defaultCurrency?: string;
      storageDriver?: string;
      reservationHoldMinutes?: number;
      legalControllerName?: string;
      legalTaxId?: string;
      legalAddress?: string;
      legalDpoEmail?: string;
      legalRetentionMonths?: number | string;
      privacyPolicyVersion?: string;
      googleSiteVerification?: string;
    };

    const cleanDomain = (serverDomain || SERVER_DOMAIN).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const parsedPort = Number(publicHttpsPort || PUBLIC_HTTPS_PORT);
    const cleanHttpsPort = Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? Math.round(parsedPort) : PUBLIC_HTTPS_PORT;
    const fallbackAppUrl = cleanHttpsPort !== 443 ? `https://${cleanDomain}:${cleanHttpsPort}` : `https://${cleanDomain}`;
    const cleanUrl = (appUrl || fallbackAppUrl).trim().replace(/\/+$/, '');
    const cleanAdminDomain = (adminDomain || `admin.${cleanDomain}`).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const holdMins = Math.min(60, Math.max(5, Number(reservationHoldMinutes || 15)));
    const driver = storageDriver === 's3' ? 's3' : 'local';

    const upsert = db.prepare(
      `INSERT INTO platform_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    );
    upsert.run('server_domain', cleanDomain || SERVER_DOMAIN);
    upsert.run('public_https_port', String(cleanHttpsPort));
    upsert.run('app_url', cleanUrl.startsWith('http') ? cleanUrl : fallbackAppUrl);
    upsert.run('admin_domain', cleanAdminDomain);
    upsert.run('admin_email', (adminEmail || '').trim());
    upsert.run('default_timezone', (defaultTimezone || 'Europe/Madrid').trim());
    upsert.run('default_currency', (defaultCurrency || 'EUR').trim().toUpperCase().slice(0, 3) || 'EUR');
    upsert.run('storage_driver', driver);
    upsert.run('reservation_hold_minutes', String(holdMins));

    if (legalControllerName !== undefined) {
      upsert.run('legal_controller_name', legalControllerName.trim().slice(0, 120) || 'MYBARBER');
    }
    if (legalTaxId !== undefined) {
      upsert.run('legal_tax_id', legalTaxId.trim().slice(0, 40));
    }
    if (legalAddress !== undefined) {
      upsert.run('legal_address', legalAddress.trim().slice(0, 200) || 'España');
    }
    if (legalDpoEmail !== undefined) {
      const cleanDpo = legalDpoEmail.trim().toLowerCase();
      if (!cleanDpo || EMAIL_REGEX.test(cleanDpo)) {
        upsert.run('legal_dpo_email', cleanDpo || `privacidad@${cleanDomain || SERVER_DOMAIN}`);
      }
    }
    if (legalRetentionMonths !== undefined) {
      const ret = Math.min(120, Math.max(1, Math.round(Number(legalRetentionMonths) || 36)));
      upsert.run('legal_retention_months', String(ret));
    }
    if (privacyPolicyVersion !== undefined && privacyPolicyVersion.trim()) {
      upsert.run('privacy_policy_version', privacyPolicyVersion.trim().slice(0, 40));
    }
    if (googleSiteVerification !== undefined) {
      const cleanToken = googleSiteVerification.trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 120);
      upsert.run('google_site_verification', cleanToken);
    }

    logAudit(req.session!.uid, 'update_platform_settings', 'platform_settings', 'global', null, {
      serverDomain: cleanDomain,
      publicHttpsPort: cleanHttpsPort,
      storageDriver: driver,
    });
    res.json({ ok: true, platformSettings: getPlatformConfig() });
  });

  router.put('/superadmin/smtp', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const { host, port, username, password, encryption, fromAddress, fromName } = req.body as {
      host?: string;
      port?: number;
      username?: string;
      password?: string;
      encryption?: string;
      fromAddress?: string;
      fromName?: string;
    };
    const cleanHost = (host || '').trim();
    const cleanPort = Number(port || 587);
    const cleanUser = (username || '').trim();
    if (!cleanHost) {
      res.status(400).json({ error: 'Indica el servidor SMTP (por ejemplo smtp.gmail.com).' });
      return;
    }
    if (!Number.isFinite(cleanPort) || cleanPort < 1 || cleanPort > 65535) {
      res.status(400).json({ error: 'Puerto SMTP inválido (usa 587 o 465).' });
      return;
    }

    let cleanPass = typeof password === 'string' ? password.trim() : '';
    if (cleanPass && cleanHost.toLowerCase().includes('gmail') && /^[a-z0-9]{4}(\s+[a-z0-9]{4}){3}$/i.test(cleanPass)) {
      cleanPass = cleanPass.replace(/\s+/g, '');
    }

    const existing = db.prepare('SELECT encrypted_password FROM smtp_settings WHERE id = 1').get() as
      | { encrypted_password: string }
      | undefined;
    const encryptedPass = cleanPass ? encryptSecret(cleanPass) : existing?.encrypted_password || '';
    const encMode = ['tls', 'ssl', 'none'].includes(encryption || '') ? encryption! : 'tls';
    const runtimeCfg = getPlatformConfig();
    const cleanFrom = (fromAddress || cleanUser || `no-reply@${runtimeCfg.server_domain || SERVER_DOMAIN}`).trim();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO smtp_settings (id, host, port, username, encrypted_password, encryption, from_address, from_name, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         host = excluded.host,
         port = excluded.port,
         username = excluded.username,
         encrypted_password = excluded.encrypted_password,
         encryption = excluded.encryption,
         from_address = excluded.from_address,
         from_name = excluded.from_name,
         updated_at = excluded.updated_at`
    ).run(
      cleanHost,
      cleanPort,
      cleanUser,
      encryptedPass,
      encMode,
      cleanFrom,
      (fromName || 'MYBARBER').trim(),
      now
    );

    logAudit(req.session!.uid, 'update_smtp', 'smtp_settings', '1');
    res.json({
      ok: true,
      smtp: {
        host: cleanHost,
        port: cleanPort,
        username: cleanUser,
        hasPassword: Boolean(encryptedPass),
        encryption: encMode,
        from_address: cleanFrom,
        from_name: (fromName || 'MYBARBER').trim(),
        updated_at: now,
      },
    });
  });

  router.put('/superadmin/email-templates/:code', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const { subject, body } = req.body as { subject?: string; body?: string };
    if (!subject || !body) {
      res.status(400).json({ error: 'Asunto y contenido de plantilla son obligatorios.' });
      return;
    }
    const resDb = db
      .prepare('UPDATE email_templates SET subject = ?, body = ?, updated_at = ? WHERE code = ?')
      .run(subject.trim(), body.trim(), new Date().toISOString(), req.params.code);
    if (!resDb.changes) {
      res.status(404).json({ error: 'Plantilla no encontrada.' });
      return;
    }
    logAudit(req.session!.uid, 'update_email_template', 'email_template', req.params.code);
    res.json({ ok: true });
  });

  router.post('/superadmin/smtp/test', requireAuth, requireRoles('superadmin'), async (req: AuthRequest, res) => {
    const { toEmail } = req.body as { toEmail?: string };
    const cfg = db.prepare('SELECT * FROM smtp_settings WHERE id = 1').get() as
      | {
          host: string;
          port: number;
          username: string;
          encrypted_password: string;
          encryption: string;
          from_address: string;
          from_name: string;
        }
      | undefined;
    if (!cfg || !cfg.host) {
      res.status(400).json({ error: 'Falta guardar el servidor SMTP (ej. smtp.gmail.com) antes de probar.' });
      return;
    }
    if (!toEmail || !toEmail.trim()) {
      res.status(400).json({ error: 'Escribe el correo destinatario en la casilla de prueba antes de enviar.' });
      return;
    }
    try {
      const pass = decryptSecret(cfg.encrypted_password);
      if (cfg.username && cfg.encrypted_password && !pass) {
        res.status(400).json({ error: 'La contraseña SMTP guardada no pudo descifrarse. Vuelve a introducirla y pulsa Guardar.' });
        return;
      }
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.encryption === 'ssl' || cfg.port === 465,
        requireTLS: cfg.encryption === 'tls',
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        auth: cfg.username ? { user: cfg.username, pass } : undefined,
      });
      await transporter.verify();
      await transporter.sendMail({
        from: `"${cfg.from_name || 'MYBARBER'}" <${cfg.from_address || cfg.username || `no-reply@${SERVER_DOMAIN}`}>`,
        to: toEmail.trim(),
        subject: `MYBARBER SMTP Verificado (${SERVER_DOMAIN})`,
        text: `Prueba de correo SMTP completada correctamente desde MYBARBER (${SERVER_DOMAIN}).`,
      });
      logAudit(req.session!.uid, 'smtp_test_sent', 'smtp_settings', '1');
      res.json({ ok: true, message: `Correo de prueba enviado a ${toEmail.trim()} desde ${cfg.from_address}.` });
    } catch (err) {
      res.status(502).json({ error: `Fallo al conectar con SMTP: ${(err as Error).message}` });
    }
  });

  // Admin Email Invitations (client, barbershop_admin, independent_pro)
  router.post('/superadmin/invitations', requireAuth, requireRoles('superadmin'), async (req: AuthRequest, res) => {
    const { email, role, customMessage } = req.body as {
      email?: string;
      role?: string;
      customMessage?: string;
    };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      res.status(400).json({ error: 'Introduce un correo electrónico válido.' });
      return;
    }
    const allowedInviteRoles = ['client', 'barbershop_admin', 'independent_pro'] as const;
    if (!role || !allowedInviteRoles.includes(role as (typeof allowedInviteRoles)[number])) {
      res.status(400).json({ error: 'Selecciona el tipo de cuenta: cliente, barbería o peluquero a domicilio.' });
      return;
    }
    const targetRole = role as (typeof allowedInviteRoles)[number];

    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existingUser) {
      res.status(409).json({ error: 'Ya existe un usuario registrado con ese correo electrónico.' });
      return;
    }

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const id = `inv_${crypto.randomUUID()}`;
    const token = crypto.randomBytes(24).toString('base64url');
    const cleanMsg = (customMessage || '').trim().slice(0, 400);

    db.prepare(
      `UPDATE platform_invitations SET status = 'revoked' WHERE email = ? AND status = 'pending'`
    ).run(cleanEmail);

    db.prepare(
      `INSERT INTO platform_invitations (
        id, token, email, role, invited_by_user_id, custom_message, status, email_sent, email_error, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, '', ?, ?)`
    ).run(id, token, cleanEmail, targetRole, req.session!.uid, cleanMsg, expiresAt, now);

    const invitePath = `/?invite=${encodeURIComponent(token)}`;
    const inviteUrl = `${resolveInviteBaseUrl()}${invitePath}`;

    const mailResult = await trySendInvitationEmail({
      toEmail: cleanEmail,
      role: targetRole,
      inviteUrl,
      customMessage: cleanMsg,
    });

    db.prepare('UPDATE platform_invitations SET email_sent = ?, email_error = ? WHERE id = ?').run(
      mailResult.sent ? 1 : 0,
      mailResult.error,
      id
    );

    logAudit(req.session!.uid, 'send_invitation', 'platform_invitation', id, null, {
      email: cleanEmail,
      role: targetRole,
      emailSent: mailResult.sent,
    });

    res.status(201).json({
      ok: true,
      emailSent: mailResult.sent,
      emailError: mailResult.error,
      inviteUrl,
      invitePath,
      invitation: {
        id,
        email: cleanEmail,
        role: targetRole,
        custom_message: cleanMsg,
        status: 'pending',
        email_sent: mailResult.sent ? 1 : 0,
        email_error: mailResult.error,
        expires_at: expiresAt,
        accepted_at: null,
        created_at: now,
        invite_path: invitePath,
        invite_url: inviteUrl,
      },
    });
  });

  router.post('/superadmin/invitations/:id/resend', requireAuth, requireRoles('superadmin'), async (req: AuthRequest, res) => {
    const inv = db
      .prepare('SELECT id, token, email, role, custom_message, status FROM platform_invitations WHERE id = ?')
      .get(req.params.id) as
      | {
          id: string;
          token: string;
          email: string;
          role: 'client' | 'barbershop_admin' | 'independent_pro';
          custom_message: string;
          status: string;
        }
      | undefined;

    if (!inv) {
      res.status(404).json({ error: 'Invitación no encontrada.' });
      return;
    }
    if (inv.status === 'accepted') {
      res.status(409).json({ error: 'Esta invitación ya fue aceptada por el usuario.' });
      return;
    }
    if (inv.status === 'revoked') {
      res.status(400).json({ error: 'Esta invitación fue revocada. Crea una nueva.' });
      return;
    }

    const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const invitePath = `/?invite=${encodeURIComponent(inv.token)}`;
    const inviteUrl = `${resolveInviteBaseUrl()}${invitePath}`;

    const mailResult = await trySendInvitationEmail({
      toEmail: inv.email,
      role: inv.role,
      inviteUrl,
      customMessage: inv.custom_message,
    });

    db.prepare(
      `UPDATE platform_invitations SET status = 'pending', expires_at = ?, email_sent = ?, email_error = ? WHERE id = ?`
    ).run(newExpiresAt, mailResult.sent ? 1 : 0, mailResult.error, inv.id);

    logAudit(req.session!.uid, 'resend_invitation', 'platform_invitation', inv.id, null, {
      email: inv.email,
      emailSent: mailResult.sent,
    });

    res.json({
      ok: true,
      emailSent: mailResult.sent,
      emailError: mailResult.error,
      inviteUrl,
      invitePath,
    });
  });

  router.delete('/superadmin/invitations/:id', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const inv = db
      .prepare('SELECT id, email, status FROM platform_invitations WHERE id = ?')
      .get(req.params.id) as { id: string; email: string; status: string } | undefined;
    if (!inv) {
      res.status(404).json({ error: 'Invitación no encontrada.' });
      return;
    }
    db.prepare('DELETE FROM platform_invitations WHERE id = ?').run(inv.id);
    logAudit(req.session!.uid, 'delete_invitation', 'platform_invitation', inv.id, null, { email: inv.email });
    res.json({ ok: true });
  });

  // Delegated Support Access (logged with reason in audit_logs)
  router.post('/superadmin/impersonate', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    const { targetUserId, reason } = req.body as { targetUserId?: string; reason?: string };
    if (!targetUserId || !reason || reason.trim().length < 5) {
      res.status(400).json({ error: 'Debes indicar el motivo del acceso delegado (mínimo 5 caracteres).' });
      return;
    }
    const target = db
      .prepare('SELECT id, email, full_name, role, loyalty_points FROM users WHERE id = ?')
      .get(targetUserId) as
      | { id: string; email: string; full_name: string; role: string; loyalty_points: number }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Usuario destino no encontrado.' });
      return;
    }
    logAudit(req.session!.uid, 'delegated_access', 'user', target.id, reason.trim(), { targetRole: target.role }, target.id);
    const token = signSessionToken(
      { uid: target.id, role: target.role, email: target.email, impersonatedBy: req.session!.email },
      2
    );
    res.json({
      token,
      user: {
        id: target.id,
        email: target.email,
        fullName: target.full_name,
        role: target.role,
        loyaltyPoints: target.loyalty_points,
        impersonatedBy: req.session!.email,
      },
    });
  });

  // Backups & Server Migration (Superadmin only)
  const backupUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 150 * 1024 * 1024 },
  });

  router.get('/superadmin/backup/info', requireAuth, requireRoles('superadmin'), (_req: AuthRequest, res) => {
    res.json({ inventory: getBackupInventory() });
  });

  router.get('/superadmin/backup/download', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    try {
      const cfg = getPlatformConfig();
      const { buffer, filename, manifest } = createFullBackupArchive(cfg);
      logAudit(req.session!.uid, 'backup_downloaded', 'system', filename, null, {
        dbBytes: manifest.dbBytes,
        uploadsCount: manifest.uploadsCount,
      });
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Error al generar el archivo de respaldo.' });
    }
  });

  router.get('/superadmin/backup/json', requireAuth, requireRoles('superadmin'), (req: AuthRequest, res) => {
    try {
      const payload = buildLogicalJsonExport();
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
      const filename = `mybarber-data-${stamp}.json`;
      logAudit(req.session!.uid, 'backup_json_downloaded', 'system', filename);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(JSON.stringify(payload, null, 2));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Error al exportar datos JSON.' });
    }
  });

  router.post(
    '/superadmin/backup/restore',
    requireAuth,
    requireRoles('superadmin'),
    backupUpload.single('backup'),
    (req: AuthRequest, res) => {
      try {
        if (!req.file?.buffer) {
          res.status(400).json({ error: 'Adjunta un archivo de copia de seguridad (.tar.gz).' });
          return;
        }
        const result = restoreFromBackupArchive(req.file.buffer);
        logAudit(req.session!.uid, 'backup_restored', 'system', req.file.originalname, null, result);
        res.json({
          ok: true,
          message: `Copia restaurada correctamente (${result.restoredUploadsCount} archivos multimedia). Se guardó respaldo previo automático (${result.safetyBackupFilename}).`,
          ...result,
        });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message || 'No se pudo restaurar la copia de seguridad.' });
      }
    }
  );

  // ---------------- REAL-TIME MESSAGING / CHAT PLATFORM ----------------
  const formatThreadForUser = (row: Record<string, unknown>, viewerUid: string, onlineSet: Set<string>) => {
    const isA = row.participant_a_id === viewerUid;
    const otherUserId = String(isA ? row.participant_b_id : row.participant_a_id);
    const otherUser = db
      .prepare('SELECT id, full_name, avatar_url, role FROM users WHERE id = ?')
      .get(otherUserId) as { id: string; full_name: string; avatar_url: string | null; role: string } | undefined;
    const unreadRow = db
      .prepare(
        `SELECT COUNT(*) as c FROM chat_messages
         WHERE thread_id = ? AND sender_user_id != ? AND is_read = 0`
      )
      .get(String(row.id), viewerUid) as { c: number };

    return {
      id: String(row.id),
      otherUserId,
      otherFullName: otherUser?.full_name || 'Usuario',
      otherAvatarUrl: otherUser?.avatar_url || null,
      otherRole: otherUser?.role || 'client',
      contextType: String(row.context_type || 'direct'),
      barbershopId: (row.barbershop_id as string | null) || null,
      professionalId: (row.professional_id as string | null) || null,
      bookingId: (row.booking_id as string | null) || null,
      contextLabel: String(row.context_label || ''),
      lastMessagePreview: String(row.last_message_preview || ''),
      lastMessageAt: String(row.last_message_at || row.created_at),
      unreadCount: Number(unreadRow?.c || 0),
      isOnline: onlineSet.has(otherUserId),
    };
  };

  router.get('/chat/unread', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const row = db
      .prepare(
        `SELECT COUNT(*) as c
         FROM chat_messages m
         JOIN chat_threads t ON t.id = m.thread_id
         WHERE (t.participant_a_id = ? OR t.participant_b_id = ?)
           AND m.sender_user_id != ?
           AND m.is_read = 0`
      )
      .get(uid, uid, uid) as { c: number };
    res.json({ unreadCount: Number(row?.c || 0) });
  });

  router.get('/chat/contacts', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const role = req.session!.role;
    const onlineSet = getOnlineUserIds();
    const map = new Map<
      string,
      {
        userId: string;
        fullName: string;
        avatarUrl: string | null;
        role: string;
        subtitle: string;
        contextType: string;
        barbershopId: string | null;
        professionalId: string | null;
        isOnline: boolean;
      }
    >();

    if (role === 'client' || role === 'superadmin') {
      const shops = db
        .prepare(
          `SELECT b.id as barbershop_id, b.name as shop_name, b.logo_url, u.id as user_id, u.full_name, u.avatar_url, u.role
           FROM barbershops b
           JOIN users u ON u.id = b.owner_user_id
           WHERE b.status = 'active' AND COALESCE(b.approval_status, 'approved') = 'approved'
             AND u.is_active = 1 AND COALESCE(u.approval_status, 'approved') = 'approved' AND u.id != ?`
        )
        .all(uid) as Array<Record<string, unknown>>;
      for (const s of shops) {
        const contactUid = String(s.user_id);
        map.set(contactUid, {
          userId: contactUid,
          fullName: String(s.shop_name || s.full_name),
          avatarUrl: (s.logo_url as string | null) || (s.avatar_url as string | null) || null,
          role: String(s.role),
          subtitle: `Barbería · ${String(s.full_name)}`,
          contextType: 'shop',
          barbershopId: String(s.barbershop_id),
          professionalId: null,
          isOnline: onlineSet.has(contactUid),
        });
      }

      const pros = db
        .prepare(
          `SELECT p.id as professional_id, p.display_name, p.avatar_url, p.home_service_enabled,
                  u.id as user_id, u.role, bs.id as barbershop_id, bs.name as shop_name
           FROM professionals p
           JOIN users u ON u.id = p.user_id
           LEFT JOIN employees e ON e.professional_id = p.id AND e.status = 'active'
           LEFT JOIN barbershops bs ON bs.id = e.barbershop_id
           WHERE u.is_active = 1 AND COALESCE(u.approval_status, 'approved') = 'approved'
             AND COALESCE(p.approval_status, 'approved') = 'approved'
             AND u.id != ? AND (bs.id IS NULL OR (bs.status = 'active' AND COALESCE(bs.approval_status, 'approved') = 'approved'))`
        )
        .all(uid) as Array<Record<string, unknown>>;
      for (const p of pros) {
        const contactUid = String(p.user_id);
        if (!map.has(contactUid)) {
          map.set(contactUid, {
            userId: contactUid,
            fullName: String(p.display_name),
            avatarUrl: (p.avatar_url as string | null) || null,
            role: String(p.role),
            subtitle: p.home_service_enabled
              ? 'Peluquero a domicilio'
              : p.shop_name
              ? `Peluquero en ${String(p.shop_name)}`
              : 'Peluquero',
            contextType: 'pro',
            barbershopId: (p.barbershop_id as string | null) || null,
            professionalId: String(p.professional_id),
            isOnline: onlineSet.has(contactUid),
          });
        }
      }
    }

    if (role === 'barbershop_admin') {
      const team = db
        .prepare(
          `SELECT p.id as professional_id, p.display_name, p.avatar_url, e.role_title, b.id as barbershop_id,
                  u.id as user_id, u.role
           FROM barbershops b
           JOIN employees e ON e.barbershop_id = b.id
           JOIN professionals p ON p.id = e.professional_id
           JOIN users u ON u.id = p.user_id
           WHERE b.owner_user_id = ? AND e.status = 'active' AND u.is_active = 1 AND u.id != ?`
        )
        .all(uid, uid) as Array<Record<string, unknown>>;
      for (const t of team) {
        const contactUid = String(t.user_id);
        map.set(contactUid, {
          userId: contactUid,
          fullName: String(t.display_name),
          avatarUrl: (t.avatar_url as string | null) || null,
          role: String(t.role),
          subtitle: `Tu equipo · ${String(t.role_title)}`,
          contextType: 'team',
          barbershopId: String(t.barbershop_id),
          professionalId: String(t.professional_id),
          isOnline: onlineSet.has(contactUid),
        });
      }

      const clients = db
        .prepare(
          `SELECT DISTINCT u.id as user_id, u.full_name, u.avatar_url, u.role, b.id as barbershop_id
           FROM bookings bk
           JOIN barbershops b ON b.id = bk.barbershop_id
           JOIN users u ON u.id = bk.client_user_id
           WHERE b.owner_user_id = ? AND u.is_active = 1 AND u.id != ?`
        )
        .all(uid, uid) as Array<Record<string, unknown>>;
      for (const c of clients) {
        const contactUid = String(c.user_id);
        if (!map.has(contactUid)) {
          map.set(contactUid, {
            userId: contactUid,
            fullName: String(c.full_name),
            avatarUrl: (c.avatar_url as string | null) || null,
            role: String(c.role),
            subtitle: 'Cliente con reserva en tu barbería',
            contextType: 'booking',
            barbershopId: String(c.barbershop_id),
            professionalId: null,
            isOnline: onlineSet.has(contactUid),
          });
        }
      }
    }

    if (role === 'barber' || role === 'independent_pro') {
      const bosses = db
        .prepare(
          `SELECT b.id as barbershop_id, b.name as shop_name, b.logo_url, u.id as user_id, u.full_name, u.avatar_url, u.role
           FROM professionals p
           JOIN employees e ON e.professional_id = p.id
           JOIN barbershops b ON b.id = e.barbershop_id
           JOIN users u ON u.id = b.owner_user_id
           WHERE p.user_id = ? AND e.status = 'active' AND u.is_active = 1 AND u.id != ?`
        )
        .all(uid, uid) as Array<Record<string, unknown>>;
      for (const b of bosses) {
        const contactUid = String(b.user_id);
        map.set(contactUid, {
          userId: contactUid,
          fullName: String(b.full_name),
          avatarUrl: (b.logo_url as string | null) || (b.avatar_url as string | null) || null,
          role: String(b.role),
          subtitle: `Jefe · ${String(b.shop_name)}`,
          contextType: 'team',
          barbershopId: String(b.barbershop_id),
          professionalId: null,
          isOnline: onlineSet.has(contactUid),
        });
      }

      const clients = db
        .prepare(
          `SELECT DISTINCT u.id as user_id, u.full_name, u.avatar_url, u.role
           FROM bookings bk
           JOIN professionals p ON p.id = bk.professional_id
           JOIN users u ON u.id = bk.client_user_id
           WHERE p.user_id = ? AND u.is_active = 1 AND u.id != ?`
        )
        .all(uid, uid) as Array<Record<string, unknown>>;
      for (const c of clients) {
        const contactUid = String(c.user_id);
        if (!map.has(contactUid)) {
          map.set(contactUid, {
            userId: contactUid,
            fullName: String(c.full_name),
            avatarUrl: (c.avatar_url as string | null) || null,
            role: String(c.role),
            subtitle: 'Cliente con reserva contigo',
            contextType: 'booking',
            barbershopId: null,
            professionalId: null,
            isOnline: onlineSet.has(contactUid),
          });
        }
      }
    }

    res.json({ contacts: Array.from(map.values()) });
  });

  router.get('/chat/threads', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const onlineSet = getOnlineUserIds();
    const rows = db
      .prepare(
        `SELECT * FROM chat_threads
         WHERE participant_a_id = ? OR participant_b_id = ?
         ORDER BY last_message_at DESC`
      )
      .all(uid, uid) as Array<Record<string, unknown>>;

    res.json({ threads: rows.map((r) => formatThreadForUser(r, uid, onlineSet)) });
  });

  router.post('/chat/threads', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const role = req.session!.role;
    const { targetUserId, barbershopId, professionalId, bookingId, contextType, contextLabel } = req.body as {
      targetUserId?: string;
      barbershopId?: string;
      professionalId?: string;
      bookingId?: string;
      contextType?: string;
      contextLabel?: string;
    };

    let resolvedTargetUid = targetUserId ? targetUserId.trim() : '';
    let resolvedShopId = barbershopId || null;
    let resolvedProId = professionalId || null;
    let resolvedBookingId = bookingId || null;
    let resolvedType = contextType || 'direct';
    let resolvedLabel = (contextLabel || '').trim();

    if (bookingId) {
      const bk = db
        .prepare(
          `SELECT bk.id, bk.booking_code, bk.client_user_id, bk.barbershop_id, bk.professional_id,
                  p.user_id as pro_user_id, b.owner_user_id as shop_owner_id, b.name as shop_name
           FROM bookings bk
           JOIN professionals p ON p.id = bk.professional_id
           LEFT JOIN barbershops b ON b.id = bk.barbershop_id
           WHERE bk.id = ?`
        )
        .get(bookingId) as Record<string, unknown> | undefined;
      if (!bk) {
        res.status(404).json({ error: 'Reserva no encontrada.' });
        return;
      }
      const isParticipant =
        role === 'superadmin' ||
        bk.client_user_id === uid ||
        bk.pro_user_id === uid ||
        bk.shop_owner_id === uid;
      if (!isParticipant) {
        res.status(403).json({ error: 'No tienes acceso a esa reserva.' });
        return;
      }
      if (!resolvedTargetUid) {
        resolvedTargetUid = bk.client_user_id === uid ? String(bk.pro_user_id) : String(bk.client_user_id);
      }
      resolvedShopId = (bk.barbershop_id as string | null) || resolvedShopId;
      resolvedProId = String(bk.professional_id);
      resolvedType = 'booking';
      if (!resolvedLabel) resolvedLabel = `Reserva ${String(bk.booking_code)}`;
    } else if (!resolvedTargetUid && professionalId) {
      const pro = db
        .prepare('SELECT id, user_id, display_name FROM professionals WHERE id = ?')
        .get(professionalId) as { id: string; user_id: string; display_name: string } | undefined;
      if (!pro) {
        res.status(404).json({ error: 'Profesional no encontrado.' });
        return;
      }
      resolvedTargetUid = pro.user_id;
      resolvedProId = pro.id;
      resolvedType = 'pro';
      if (!resolvedLabel) resolvedLabel = pro.display_name;
    } else if (!resolvedTargetUid && barbershopId) {
      const shop = db
        .prepare("SELECT id, owner_user_id, name FROM barbershops WHERE id = ? AND status = 'active'")
        .get(barbershopId) as { id: string; owner_user_id: string; name: string } | undefined;
      if (!shop) {
        res.status(404).json({ error: 'Barbería no encontrada.' });
        return;
      }
      resolvedTargetUid = shop.owner_user_id;
      resolvedShopId = shop.id;
      resolvedType = 'shop';
      if (!resolvedLabel) resolvedLabel = shop.name;
    }

    if (!resolvedTargetUid) {
      res.status(400).json({ error: 'Indica el destinatario de la conversación.' });
      return;
    }
    if (resolvedTargetUid === uid) {
      res.status(400).json({ error: 'No puedes abrir un chat contigo mismo.' });
      return;
    }

    const targetUser = db
      .prepare('SELECT id, full_name, role, is_active FROM users WHERE id = ?')
      .get(resolvedTargetUid) as { id: string; full_name: string; role: string; is_active: number } | undefined;
    if (!targetUser || !targetUser.is_active) {
      res.status(404).json({ error: 'Usuario destinatario no disponible.' });
      return;
    }

    // Tenant / role authorization guard for opening direct threads
    if (role === 'client') {
      const allowedTarget = ['barbershop_admin', 'barber', 'independent_pro', 'superadmin'].includes(targetUser.role);
      if (!allowedTarget) {
        res.status(403).json({ error: 'Los clientes solo pueden chatear con barberías o peluqueros.' });
        return;
      }
    }

    const [partA, partB] = [uid, resolvedTargetUid].sort();
    let thread = db
      .prepare('SELECT * FROM chat_threads WHERE participant_a_id = ? AND participant_b_id = ?')
      .get(partA, partB) as Record<string, unknown> | undefined;

    if (!thread) {
      const id = `thr_${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO chat_threads (
          id, participant_a_id, participant_b_id, context_type, barbershop_id, professional_id, booking_id, context_label, last_message_preview, last_message_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
      ).run(id, partA, partB, resolvedType, resolvedShopId, resolvedProId, resolvedBookingId, resolvedLabel, now, now);
      thread = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(id) as Record<string, unknown>;
    } else if (resolvedLabel || resolvedShopId || resolvedProId || resolvedBookingId) {
      db.prepare(
        `UPDATE chat_threads SET
          context_type = COALESCE(?, context_type),
          barbershop_id = COALESCE(?, barbershop_id),
          professional_id = COALESCE(?, professional_id),
          booking_id = COALESCE(?, booking_id),
          context_label = CASE WHEN ? != '' THEN ? ELSE context_label END
         WHERE id = ?`
      ).run(
        resolvedType,
        resolvedShopId,
        resolvedProId,
        resolvedBookingId,
        resolvedLabel,
        resolvedLabel,
        String(thread.id)
      );
      thread = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(String(thread.id)) as Record<string, unknown>;
    }

    const onlineSet = getOnlineUserIds();
    res.status(201).json({ thread: formatThreadForUser(thread, uid, onlineSet) });
  });

  router.get('/chat/threads/:id/messages', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const thread = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!thread) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }
    if (thread.participant_a_id !== uid && thread.participant_b_id !== uid) {
      res.status(403).json({ error: 'No perteneces a esta conversación.' });
      return;
    }

    const readAt = new Date().toISOString();
    const upd = db
      .prepare(
        `UPDATE chat_messages SET is_read = 1, read_at = ?
         WHERE thread_id = ? AND sender_user_id != ? AND is_read = 0`
      )
      .run(readAt, String(thread.id), uid);

    if (upd.changes > 0) {
      const otherId = String(thread.participant_a_id === uid ? thread.participant_b_id : thread.participant_a_id);
      broadcastToUsers([otherId], {
        type: 'chat:read',
        threadId: String(thread.id),
        readerUserId: uid,
        readAt,
      });
    }

    const messages = db
      .prepare(
        `SELECT m.*, u.full_name as sender_name, u.avatar_url as sender_avatar, u.role as sender_role
         FROM chat_messages m
         JOIN users u ON u.id = m.sender_user_id
         WHERE m.thread_id = ?
         ORDER BY m.created_at ASC`
      )
      .all(String(thread.id));

    const onlineSet = getOnlineUserIds();
    res.json({ thread: formatThreadForUser(thread, uid, onlineSet), messages });
  });

  router.post('/chat/threads/:id/messages', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const thread = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!thread) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }
    if (thread.participant_a_id !== uid && thread.participant_b_id !== uid) {
      res.status(403).json({ error: 'No perteneces a esta conversación.' });
      return;
    }

    const { body, clientMsgId } = req.body as { body?: string; clientMsgId?: string };
    const cleanBody = (body || '').trim();
    if (!cleanBody) {
      res.status(400).json({ error: 'Escribe un mensaje antes de enviar.' });
      return;
    }
    if (cleanBody.length > 2000) {
      res.status(400).json({ error: 'El mensaje no puede superar 2000 caracteres.' });
      return;
    }

    const cleanClientId = clientMsgId ? clientMsgId.trim() : null;
    if (cleanClientId) {
      const existing = db
        .prepare(
          `SELECT m.*, u.full_name as sender_name, u.avatar_url as sender_avatar, u.role as sender_role
           FROM chat_messages m
           JOIN users u ON u.id = m.sender_user_id
           WHERE m.thread_id = ? AND m.sender_user_id = ? AND m.client_msg_id = ?`
        )
        .get(String(thread.id), uid, cleanClientId);
      if (existing) {
        res.status(200).json({ message: existing });
        return;
      }
    }

    const msgId = `msg_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const preview = cleanBody.slice(0, 120);

    db.prepare(
      `INSERT INTO chat_messages (id, thread_id, sender_user_id, client_msg_id, body, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`
    ).run(msgId, String(thread.id), uid, cleanClientId, cleanBody, now);

    db.prepare(`UPDATE chat_threads SET last_message_preview = ?, last_message_at = ? WHERE id = ?`).run(
      preview,
      now,
      String(thread.id)
    );

    const message = db
      .prepare(
        `SELECT m.*, u.full_name as sender_name, u.avatar_url as sender_avatar, u.role as sender_role
         FROM chat_messages m
         JOIN users u ON u.id = m.sender_user_id
         WHERE m.id = ?`
      )
      .get(msgId) as Record<string, unknown>;

    const otherId = String(thread.participant_a_id === uid ? thread.participant_b_id : thread.participant_a_id);
    const onlineSet = getOnlineUserIds();
    if (!onlineSet.has(otherId)) {
      notifyUser(
        otherId,
        'chat_message',
        `Nuevo mensaje de ${String(message.sender_name || 'Usuario')}`,
        preview
      );
    }

    broadcastToUsers([uid, otherId], {
      type: 'chat:message',
      threadId: String(thread.id),
      message,
    });

    res.status(201).json({ message });
  });

  router.post('/chat/threads/:id/read', requireAuth, (req: AuthRequest, res) => {
    const uid = req.session!.uid;
    const thread = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!thread) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }
    if (thread.participant_a_id !== uid && thread.participant_b_id !== uid) {
      res.status(403).json({ error: 'No perteneces a esta conversación.' });
      return;
    }

    const readAt = new Date().toISOString();
    const upd = db
      .prepare(
        `UPDATE chat_messages SET is_read = 1, read_at = ?
         WHERE thread_id = ? AND sender_user_id != ? AND is_read = 0`
      )
      .run(readAt, String(thread.id), uid);

    if (upd.changes > 0) {
      const otherId = String(thread.participant_a_id === uid ? thread.participant_b_id : thread.participant_a_id);
      broadcastToUsers([otherId], {
        type: 'chat:read',
        threadId: String(thread.id),
        readerUserId: uid,
        readAt,
      });
    }

    res.json({ ok: true, markedRead: upd.changes });
  });

  // Global JSON error middleware (handles Multer size limits and malformed payloads cleanly)
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'El archivo supera el tamaño máximo permitido (25 MB).' });
        return;
      }
      res.status(400).json({ error: `Error al subir archivo: ${err.message}` });
      return;
    }
    const e = err as { status?: number; message?: string };
    res.status(e.status && e.status >= 400 ? e.status : 500).json({
      error: e.message || 'Error interno del servidor.',
    });
  });

  return router;
}
