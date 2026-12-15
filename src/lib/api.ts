export const SERVER_DOMAIN = 'mybarber.es';
export const API_BASE = '/api/v1';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data as T;
}

export function formatEur(cents: number): string {
  return `${(cents / 100).toFixed(2).replace('.', ',')} €`;
}

export function safeImageUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.startsWith('/src/') || url.startsWith('/uploads/') || url.startsWith('https://')) {
    return url;
  }
  return '';
}

export function toLocalDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizePhoneDigits(phone?: string | null): { e164: string; waDigits: string } | null {
  if (!phone || !phone.trim()) return null;
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length < 7) return null;
  // Default Spanish 9-digit mobile/landline numbers (6xx, 7xx, 8xx, 9xx) to +34
  if (!hasPlus && digits.length === 9 && /^[6789]/.test(digits)) {
    digits = `34${digits}`;
  }
  return {
    e164: `+${digits}`,
    waDigits: digits,
  };
}

export function formatTelHref(phone?: string | null): string {
  const norm = normalizePhoneDigits(phone);
  return norm ? `tel:${norm.e164}` : '';
}

export function formatWhatsAppUrl(phone?: string | null, message?: string): string {
  const norm = normalizePhoneDigits(phone);
  if (!norm) return '';
  const query = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${norm.waDigits}${query}`;
}

