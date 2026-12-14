import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import Stripe from 'stripe';

const rawEnvDomain = (process.env.SERVER_DOMAIN || '').trim();
export const SERVER_DOMAIN =
  !rawEnvDomain || rawEnvDomain === 'amrani09.ddns.net' ? 'mybarber.es' : rawEnvDomain;
const parsedPublicHttpsPort = Number(process.env.PUBLIC_HTTPS_PORT);
export const PUBLIC_HTTPS_PORT =
  Number.isFinite(parsedPublicHttpsPort) && parsedPublicHttpsPort >= 1 && parsedPublicHttpsPort <= 65535
    ? Math.round(parsedPublicHttpsPort)
    : 443;
export const PUBLIC_BASE_URL = (
  process.env.APP_URL ||
  (PUBLIC_HTTPS_PORT !== 443 ? `https://${SERVER_DOMAIN}:${PUBLIC_HTTPS_PORT}` : `https://${SERVER_DOMAIN}`)
).replace(/\/+$/, '');
export const PORT = Number(process.env.PORT || 3000);
export const CURRENT_PRIVACY_VERSION = '2026-12-v1';
export const CURRENT_TERMS_VERSION = '2026-12-v1';
export const CURRENT_COOKIE_VERSION = '2026-12-v1';

export function getLocalDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const PORTFOLIO_UPLOADS_DIR = path.resolve(UPLOADS_DIR, 'portfolio');
export const PROFILE_UPLOADS_DIR = path.resolve(UPLOADS_DIR, 'profiles');

for (const dir of [DATA_DIR, UPLOADS_DIR, PORTFOLIO_UPLOADS_DIR, PROFILE_UPLOADS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const secretFile = path.join(DATA_DIR, '.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();
const ENCRYPTION_KEY = crypto.createHash('sha256').update(SESSION_SECRET).digest();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export interface SessionPayload {
  uid: string;
  role: string;
  email: string;
  impersonatedBy?: string;
  purpose?: 'session' | 'mfa_challenge';
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp' | 'purpose'>, ttlHours = 24): string {
  const full: SessionPayload = {
    ...payload,
    purpose: 'session',
    exp: Date.now() + ttlHours * 3600 * 1000,
  };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    if (decoded.purpose && decoded.purpose !== 'session') return null;
    return decoded;
  } catch {
    return null;
  }
}

export function signMfaTicket(uid: string): string {
  const full = { uid, purpose: 'mfa_challenge', exp: Date.now() + 5 * 60 * 1000 };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyMfaTicket(ticket: string): { uid: string } | null {
  if (!ticket || !ticket.includes('.')) return null;
  const [body, sig] = ticket.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      uid?: string;
      purpose?: string;
      exp?: number;
    };
    if (!decoded.uid || decoded.purpose !== 'mfa_challenge' || !decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return { uid: decoded.uid };
  } catch {
    return null;
  }
}

export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashEmailOtpCode(scopeId: string, code: string): string {
  const clean = code.replace(/\s+/g, '');
  return crypto.createHmac('sha256', SESSION_SECRET).update(`${scopeId}:${clean}`).digest('hex');
}

export function verifyEmailOtpCode(scopeId: string, inputCode: string, storedHash: string): boolean {
  const clean = inputCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean) || !storedHash) return false;
  const candidateHex = hashEmailOtpCode(scopeId, clean);
  const a = Buffer.from(candidateHex, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signRegEmailTicket(pendingId: string): string {
  const full = { pendingId, purpose: 'register_email', exp: Date.now() + 15 * 60 * 1000 };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyRegEmailTicket(ticket: string): { pendingId: string } | null {
  if (!ticket || !ticket.includes('.')) return null;
  const [body, sig] = ticket.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      pendingId?: string;
      purpose?: string;
      exp?: number;
    };
    if (!decoded.pendingId || decoded.purpose !== 'register_email' || !decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return { pendingId: decoded.pendingId };
  } catch {
    return null;
  }
}

export function signRegMfaTicket(pendingId: string): string {
  const full = { pendingId, purpose: 'register_mfa', exp: Date.now() + 15 * 60 * 1000 };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyRegMfaTicket(ticket: string): { pendingId: string } | null {
  if (!ticket || !ticket.includes('.')) return null;
  const [body, sig] = ticket.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      pendingId?: string;
      purpose?: string;
      exp?: number;
    };
    if (!decoded.pendingId || decoded.purpose !== 'register_mfa' || !decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return { pendingId: decoded.pendingId };
  } catch {
    return null;
  }
}

export function encryptSecret(plainText: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText: string): string {
  if (!cipherText) return '';
  const parts = cipherText.split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return decipher.update(Buffer.from(dataHex, 'hex')).toString('utf8') + decipher.final('utf8');
  } catch {
    return '';
  }
}

export function getStripeClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.trim() === '') return null;
  return new Stripe(key);
}

// Validate real file signature (magic bytes) rather than trusting file extension
export function detectRealMediaMime(buffer: Buffer): { mime: string; mediaType: 'image' | 'video'; ext: string } | null {
  if (buffer.length < 12) return null;
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', mediaType: 'image', ext: 'jpg' };
  }
  // PNG
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { mime: 'image/png', mediaType: 'image', ext: 'png' };
  }
  // WebP (RIFF....WEBP)
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', mediaType: 'image', ext: 'webp' };
  }
  // MP4 (....ftyp)
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { mime: 'video/mp4', mediaType: 'video', ext: 'mp4' };
  }
  // WebM (1A 45 DF A3)
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { mime: 'video/webm', mediaType: 'video', ext: 'webm' };
  }
  return null;
}
