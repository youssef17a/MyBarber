import { db } from './db.ts';

export interface SlotOption {
  startIso: string;
  endIso: string;
  label: string;
  seatId: string | null;
  seatName: string | null;
  isImmediateWindow: boolean;
}

export interface HomeQuoteResult {
  covered: boolean;
  distanceKm: number;
  maxRadiusKm: number;
  estimatedTravelMinutes: number;
  travelFeeCents: number;
  reason?: string;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

// Approximate coordinates for Spanish cities, provinces & urban districts (fallback when GPS or Geocoding API is unavailable)
const CITY_COORDS: Record<string, [number, number]> = {
  madrid: [40.4168, -3.7038],
  chamberi: [40.4362, -3.7038],
  salamanca: [40.4297, -3.6797],
  retiro: [40.4115, -3.6766],
  moncloa: [40.4355, -3.7195],
  chamartin: [40.4615, -3.6868],
  arganzuela: [40.3981, -3.6939],
  tetuan: [40.4606, -3.6983],
  carabanchel: [40.3836, -3.7418],
  vallecas: [40.3886, -3.6531],
  alcala: [40.4819, -3.3635],
  getafe: [40.3083, -3.7327],
  leganes: [40.3272, -3.7635],
  mostoles: [40.3223, -3.8649],
  barcelona: [41.3874, 2.1686],
  eixample: [41.3917, 2.1649],
  gracia: [41.4036, 2.1562],
  sarria: [41.3999, 2.1215],
  sants: [41.3752, 2.1332],
  poblenou: [41.4019, 2.2039],
  hospitalet: [41.3597, 2.1003],
  badalona: [41.4469, 2.2450],
  sabadell: [41.5463, 2.1086],
  terrassa: [41.5632, 2.0089],
  mataro: [41.5381, 2.4447],
  valencia: [39.4699, -0.3763],
  ruzafa: [39.4623, -0.3728],
  benimaclet: [39.4856, -0.3601],
  campanar: [39.4828, -0.3976],
  sevilla: [37.3891, -5.9845],
  triana: [37.3827, -6.0048],
  nervion: [37.3849, -5.9708],
  zaragoza: [41.6488, -0.8891],
  malaga: [36.7213, -4.4214],
  marbella: [36.5101, -4.8824],
  murcia: [37.9922, -1.1307],
  palma: [39.5696, 2.6502],
  mallorca: [39.5696, 2.6502],
  palmas: [28.1235, -15.4363],
  bilbao: [43.2630, -2.9350],
  alicante: [38.3452, -0.4810],
  elche: [38.2699, -0.7126],
  cordoba: [37.8882, -4.7794],
  valladolid: [41.6523, -4.7245],
  vigo: [42.2406, -8.7207],
  gijon: [43.5322, -5.6611],
  oviedo: [43.3614, -5.8593],
  vitoria: [42.8467, -2.6716],
  granada: [37.1773, -3.5986],
  coruna: [43.3623, -8.4115],
  tenerife: [28.4636, -16.2518],
  pamplona: [42.8125, -1.6458],
  almeria: [36.8340, -2.4637],
  santander: [43.4623, -3.8099],
  castellon: [39.9864, -0.0513],
  burgos: [42.3439, -3.6969],
  albacete: [38.9943, -1.8585],
  sebastian: [43.3183, -1.9812],
  donostia: [43.3183, -1.9812],
  logrono: [42.4627, -2.4449],
  badajoz: [38.8794, -6.9707],
  salamanca_city: [40.9701, -5.6635],
  huelva: [37.2614, -6.9447],
  lleida: [41.6176, 0.6200],
  tarragona: [41.1189, 1.2445],
  reus: [41.1561, 1.1069],
  leon: [42.5987, -5.5671],
  cadiz: [36.5271, -6.2886],
  jaen: [37.7796, -3.7849],
  ourense: [42.3358, -7.8639],
  girona: [41.9794, 2.8214],
  lugo: [43.0097, -7.5568],
  caceres: [39.4753, -6.3724],
  guadalajara: [40.6325, -3.1669],
  toledo: [39.8628, -4.0273],
  pontevedra: [42.4310, -8.6444],
  palencia: [42.0097, -4.5288],
  ciudad_real: [38.9848, -3.9274],
  zamora: [41.5035, -5.7468],
  avila: [40.6567, -4.6812],
  cuenca: [40.0704, -2.1374],
  huesca: [42.1362, -0.4087],
  segovia: [40.9429, -4.1088],
  soria: [41.7666, -2.4790],
  teruel: [40.3456, -1.1065],
};

function normalizeGeoStr(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function resolveCoordinatesFromAddress(
  addressText: string,
  fallbackLat: number,
  fallbackLng: number,
  applyDeterministicJitter = true
): [number, number] {
  const normalized = normalizeGeoStr(addressText);
  // Disambiguate Salamanca neighborhood (Madrid) vs Salamanca city if postal code or context hints it
  if (normalized.includes('salamanca') && (normalized.includes('370') || !normalized.includes('madrid'))) {
    if (normalized.includes('370') || normalized.includes('castilla')) {
      const c = CITY_COORDS.salamanca_city;
      const jitter = applyDeterministicJitter ? ((normalized.length % 7) - 3) * 0.004 : 0;
      return [c[0] + jitter, c[1] - jitter];
    }
  }
  for (const [key, coords] of Object.entries(CITY_COORDS)) {
    const cleanKey = key.replace('_', ' ');
    if (normalized.includes(cleanKey)) {
      const jitter = applyDeterministicJitter ? ((normalized.length % 7) - 3) * 0.004 : 0;
      return [coords[0] + jitter, coords[1] - jitter];
    }
  }
  return [
    applyDeterministicJitter ? fallbackLat + 0.025 : fallbackLat,
    applyDeterministicJitter ? fallbackLng - 0.018 : fallbackLng,
  ];
}

export interface GeocodeLookupResult {
  lat: number;
  lng: number;
  formattedAddress: string;
  source: 'google' | 'lookup' | 'fallback';
  quotaExceeded?: boolean;
}

const geocodeCache: Record<string, { value: GeocodeLookupResult; expiresAt: number }> = {};

export async function geocodeAddressWithFallback(params: {
  addressLine?: string;
  city?: string;
  postalCode?: string;
  fallbackLat?: number;
  fallbackLng?: number;
}): Promise<GeocodeLookupResult> {
  const parts = [params.addressLine, params.postalCode, params.city, 'España']
    .map((s) => (s || '').trim())
    .filter(Boolean);
  const query = parts.join(', ');
  const cacheKey = normalizeGeoStr(query);
  const now = Date.now();
  const cached = geocodeCache[cacheKey];
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const apiKey = (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (apiKey && query.length > 3) {
    try {
      const url = `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(query)}?regionCode=es&languageCode=es`;
      const resp = await fetch(url, {
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          'X-Goog-FieldMask': 'results.location,results.formattedAddress',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          results?: Array<{ location?: { latitude?: number; longitude?: number }; formattedAddress?: string }>;
        };
        const first = data.results?.[0];
        if (
          first?.location &&
          typeof first.location.latitude === 'number' &&
          typeof first.location.longitude === 'number'
        ) {
          const res: GeocodeLookupResult = {
            lat: Number(first.location.latitude.toFixed(6)),
            lng: Number(first.location.longitude.toFixed(6)),
            formattedAddress: first.formattedAddress || query,
            source: 'google',
          };
          geocodeCache[cacheKey] = { value: res, expiresAt: now + 12 * 3600 * 1000 };
          return res;
        }
      } else if (resp.status === 429) {
        const [fLat, fLng] = resolveCoordinatesFromAddress(
          `${params.city || ''} ${params.addressLine || ''}`,
          params.fallbackLat ?? 40.4168,
          params.fallbackLng ?? -3.7038,
          false
        );
        return {
          lat: fLat,
          lng: fLng,
          formattedAddress: query,
          source: 'lookup',
          quotaExceeded: true,
        };
      }
    } catch {
      // Fall back safely to Spanish city lookup
    }
  }

  const fbLat = params.fallbackLat ?? 40.4168;
  const fbLng = params.fallbackLng ?? -3.7038;
  const searchStr = `${params.city || ''} ${params.addressLine || ''} ${params.postalCode || ''}`;
  const normalized = normalizeGeoStr(searchStr);
  const matchedCity = Object.keys(CITY_COORDS).some((k) => normalized.includes(k.replace('_', ' ')));
  const [lat, lng] = resolveCoordinatesFromAddress(searchStr, fbLat, fbLng, Boolean(params.addressLine));
  const result: GeocodeLookupResult = {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    formattedAddress: query,
    source: matchedCity ? 'lookup' : 'fallback',
  };
  geocodeCache[cacheKey] = { value: result, expiresAt: now + 6 * 3600 * 1000 };
  return result;
}

export async function calculateHomeServiceQuoteAsync(
  professionalId: string,
  addressText: string,
  clientLat?: number,
  clientLng?: number
): Promise<HomeQuoteResult> {
  if (typeof clientLat === 'number' && typeof clientLng === 'number') {
    return calculateHomeServiceQuote(professionalId, addressText, clientLat, clientLng);
  }
  const pro = db
    .prepare(`SELECT home_base_city, home_base_lat, home_base_lng FROM professionals WHERE id = ?`)
    .get(professionalId) as
    | { home_base_city: string; home_base_lat: number; home_base_lng: number }
    | undefined;
  if (!pro) {
    return calculateHomeServiceQuote(professionalId, addressText);
  }
  const geo = await geocodeAddressWithFallback({
    addressLine: addressText,
    city: addressText.toLowerCase().includes(pro.home_base_city.toLowerCase()) ? undefined : pro.home_base_city,
    fallbackLat: pro.home_base_lat,
    fallbackLng: pro.home_base_lng,
  });
  return calculateHomeServiceQuote(professionalId, addressText, geo.lat, geo.lng);
}

export function calculateHomeServiceQuote(
  professionalId: string,
  addressText: string,
  clientLat?: number,
  clientLng?: number
): HomeQuoteResult {
  const pro = db
    .prepare(
      `SELECT home_service_enabled, home_base_lat, home_base_lng, max_radius_km, travel_fee_cents
       FROM professionals WHERE id = ?`
    )
    .get(professionalId) as
    | {
        home_service_enabled: number;
        home_base_lat: number;
        home_base_lng: number;
        max_radius_km: number;
        travel_fee_cents: number;
      }
    | undefined;

  if (!pro || !pro.home_service_enabled) {
    return {
      covered: false,
      distanceKm: 0,
      maxRadiusKm: 0,
      estimatedTravelMinutes: 0,
      travelFeeCents: 0,
      reason: 'Este profesional no ofrece servicios a domicilio actualmente.',
    };
  }

  const [lat, lng] =
    typeof clientLat === 'number' && typeof clientLng === 'number'
      ? [clientLat, clientLng]
      : resolveCoordinatesFromAddress(addressText, pro.home_base_lat, pro.home_base_lng);

  const distanceKm = haversineKm(pro.home_base_lat, pro.home_base_lng, lat, lng);
  const estimatedTravelMinutes = Math.max(10, Math.round(distanceKm * 3.2 + 8));

  if (distanceKm > pro.max_radius_km) {
    return {
      covered: false,
      distanceKm,
      maxRadiusKm: pro.max_radius_km,
      estimatedTravelMinutes,
      travelFeeCents: pro.travel_fee_cents,
      reason: `La dirección está a ${distanceKm} km y supera el radio máximo de cobertura (${pro.max_radius_km} km).`,
    };
  }

  return {
    covered: true,
    distanceKm,
    maxRadiusKm: pro.max_radius_km,
    estimatedTravelMinutes,
    travelFeeCents: pro.travel_fee_cents,
  };
}

export function repairMisplacedDefaultCoords(): void {
  const branches = db
    .prepare(`SELECT id, address_line, city, postal_code, latitude, longitude FROM branches`)
    .all() as Array<{ id: string; address_line: string; city: string; postal_code: string; latitude: number; longitude: number }>;

  for (const b of branches) {
    const cityNorm = normalizeGeoStr(b.city || '');
    const isNearDefaultMadrid = Math.abs(b.latitude - 40.4168) < 0.002 && Math.abs(b.longitude - -3.7038) < 0.002;
    if (isNearDefaultMadrid && cityNorm && !cityNorm.includes('madrid')) {
      const [lat, lng] = resolveCoordinatesFromAddress(`${b.city} ${b.address_line} ${b.postal_code}`, 40.4168, -3.7038, true);
      db.prepare(`UPDATE branches SET latitude = ?, longitude = ? WHERE id = ?`).run(
        Number(lat.toFixed(6)),
        Number(lng.toFixed(6)),
        b.id
      );
    }
  }

  const pros = db
    .prepare(`SELECT id, home_base_city, home_base_lat, home_base_lng FROM professionals`)
    .all() as Array<{ id: string; home_base_city: string; home_base_lat: number; home_base_lng: number }>;

  for (const p of pros) {
    const cityNorm = normalizeGeoStr(p.home_base_city || '');
    const isNearDefaultMadrid = Math.abs(p.home_base_lat - 40.4168) < 0.002 && Math.abs(p.home_base_lng - -3.7038) < 0.002;
    if (isNearDefaultMadrid && cityNorm && !cityNorm.includes('madrid')) {
      const [lat, lng] = resolveCoordinatesFromAddress(p.home_base_city, 40.4168, -3.7038, false);
      db.prepare(`UPDATE professionals SET home_base_lat = ?, home_base_lng = ? WHERE id = ?`).run(
        Number(lat.toFixed(6)),
        Number(lng.toFixed(6)),
        p.id
      );
    }
  }
}

export function expireStaleBookingLocks(): number {
  const now = new Date().toISOString();
  const res = db
    .prepare(
      `UPDATE bookings SET status = 'canceled'
       WHERE status = 'pending' AND lock_expires_at IS NOT NULL AND lock_expires_at < ?`
    )
    .run(now);
  return Number(res.changes || 0);
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToHHMM(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getAvailableSlots(params: {
  professionalId: string;
  serviceId: string;
  dateStr: string; // YYYY-MM-DD
  modality: 'shop' | 'home';
  branchId?: string | null;
  travelMinutes?: number;
}): SlotOption[] {
  expireStaleBookingLocks();

  const { professionalId, serviceId, dateStr, modality, branchId, travelMinutes = 0 } = params;
  const service = db
    .prepare(
      `SELECT id, duration_minutes, prep_buffer_minutes, cleanup_buffer_minutes
       FROM services WHERE id = ? AND is_active = 1`
    )
    .get(serviceId) as
    | { id: string; duration_minutes: number; prep_buffer_minutes: number; cleanup_buffer_minutes: number }
    | undefined;

  if (!service) return [];

  const targetDate = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(targetDate.getTime())) return [];
  const weekday = targetDate.getDay();

  const schedule = db
    .prepare(
      `SELECT start_time, end_time, break_start, break_end
       FROM schedules
       WHERE professional_id = ? AND weekday = ?
       ORDER BY CASE WHEN branch_id = ? THEN 0 ELSE 1 END LIMIT 1`
    )
    .get(professionalId, weekday, branchId || '') as
    | { start_time: string; end_time: string; break_start: string | null; break_end: string | null }
    | undefined;

  if (!schedule) return [];

  const pro = db
    .prepare(`SELECT min_advance_minutes FROM professionals WHERE id = ?`)
    .get(professionalId) as { min_advance_minutes: number } | undefined;

  const minAdvanceMs = (modality === 'home' ? (pro?.min_advance_minutes ?? 60) : 15) * 60000;
  const earliestAllowedMs = Date.now() + minAdvanceMs;

  const totalBlockMins =
    service.duration_minutes +
    service.prep_buffer_minutes +
    service.cleanup_buffer_minutes +
    (modality === 'home' ? travelMinutes : 0);

  const dayStartIso = new Date(targetDate.getTime() - 12 * 3600000).toISOString();
  const dayEndIso = new Date(targetDate.getTime() + 36 * 3600000).toISOString();

  const existingBookings = db
    .prepare(
      `SELECT starts_at, ends_at, seat_id FROM bookings
       WHERE professional_id = ?
         AND status IN ('pending', 'confirmed', 'in_progress')
         AND starts_at <= ? AND ends_at >= ?`
    )
    .all(professionalId, dayEndIso, dayStartIso) as Array<{
    starts_at: string;
    ends_at: string;
    seat_id: string | null;
  }>;

  const blocks = db
    .prepare(
      `SELECT starts_at, ends_at FROM schedule_blocks
       WHERE professional_id = ? AND starts_at <= ? AND ends_at >= ?`
    )
    .all(professionalId, dayEndIso, dayStartIso) as Array<{ starts_at: string; ends_at: string }>;

  // Seats available for shop modality
  let candidateSeats: Array<{ id: string; name: string }> = [];
  if (modality === 'shop' && branchId) {
    const allSeats = db
      .prepare(
        `SELECT id, name, allowed_professional_ids_json, allowed_service_ids_json
         FROM seats WHERE branch_id = ? AND status = 'active'`
      )
      .all(branchId) as Array<{
      id: string;
      name: string;
      allowed_professional_ids_json: string;
      allowed_service_ids_json: string;
    }>;

    candidateSeats = allSeats.filter((s) => {
      const allowedPros = JSON.parse(s.allowed_professional_ids_json || '[]') as string[];
      const allowedSvcs = JSON.parse(s.allowed_service_ids_json || '[]') as string[];
      const proOk = allowedPros.length === 0 || allowedPros.includes(professionalId);
      const svcOk = allowedSvcs.length === 0 || allowedSvcs.includes(serviceId);
      return proOk && svcOk;
    });
  }

  const branchBookings =
    modality === 'shop' && branchId
      ? (db
          .prepare(
            `SELECT starts_at, ends_at, seat_id FROM bookings
             WHERE branch_id = ? AND seat_id IS NOT NULL
               AND status IN ('pending', 'confirmed', 'in_progress')
               AND starts_at <= ? AND ends_at >= ?`
          )
          .all(branchId, dayEndIso, dayStartIso) as Array<{ starts_at: string; ends_at: string; seat_id: string }>)
      : [];

  const startMins = timeToMinutes(schedule.start_time);
  const endMins = timeToMinutes(schedule.end_time);
  const breakStartMins = schedule.break_start ? timeToMinutes(schedule.break_start) : null;
  const breakEndMins = schedule.break_end ? timeToMinutes(schedule.break_end) : null;

  const slots: SlotOption[] = [];
  const step = 30;
  const nowMs = Date.now();

  for (let m = startMins; m + totalBlockMins <= endMins; m += step) {
    const slotEndMins = m + totalBlockMins;
    // Skip lunch/break window
    if (breakStartMins !== null && breakEndMins !== null && m < breakEndMins && slotEndMins > breakStartMins) {
      continue;
    }

    const hhmm = minutesToHHMM(m);
    const slotStartDate = new Date(`${dateStr}T${hhmm}:00`);
    const slotStartMs = slotStartDate.getTime();
    const slotEndMs = slotStartMs + totalBlockMins * 60000;

    if (slotStartMs < earliestAllowedMs) continue;

    // Check pro bookings overlap
    const proConflict = existingBookings.some((b) => {
      const bs = new Date(b.starts_at).getTime();
      const be = new Date(b.ends_at).getTime();
      return slotStartMs < be && slotEndMs > bs;
    });
    if (proConflict) continue;

    // Check manual blocks
    const blockConflict = blocks.some((bl) => {
      const bs = new Date(bl.starts_at).getTime();
      const be = new Date(bl.ends_at).getTime();
      return slotStartMs < be && slotEndMs > bs;
    });
    if (blockConflict) continue;

    let assignedSeat: { id: string; name: string } | null = null;
    if (modality === 'shop' && branchId && candidateSeats.length > 0) {
      assignedSeat =
        candidateSeats.find((seat) => {
          const busy = branchBookings.some((b) => {
            if (b.seat_id !== seat.id) return false;
            const bs = new Date(b.starts_at).getTime();
            const be = new Date(b.ends_at).getTime();
            return slotStartMs < be && slotEndMs > bs;
          });
          return !busy;
        }) || null;

      if (!assignedSeat) continue;
    }

    slots.push({
      startIso: slotStartDate.toISOString(),
      endIso: new Date(slotEndMs).toISOString(),
      label: hhmm,
      seatId: assignedSeat?.id || null,
      seatName: assignedSeat?.name || null,
      isImmediateWindow: slotStartMs - nowMs <= 120 * 60000,
    });
  }

  return slots;
}
