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

// Approximate coordinates for major Spanish postal prefixes / cities when browser GPS is not passed
const CITY_COORDS: Record<string, [number, number]> = {
  madrid: [40.4168, -3.7038],
  chamberi: [40.4362, -3.7038],
  salamanca: [40.4297, -3.6797],
  retiro: [40.4115, -3.6766],
  moncloa: [40.4355, -3.7195],
  barcelona: [41.3874, 2.1686],
  eixample: [41.3917, 2.1649],
  valencia: [39.4699, -0.3763],
  ruzafa: [39.4623, -0.3728],
  sevilla: [37.3891, -5.9845],
};

export function resolveCoordinatesFromAddress(addressText: string, fallbackLat: number, fallbackLng: number): [number, number] {
  const normalized = addressText.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const [key, coords] of Object.entries(CITY_COORDS)) {
    if (normalized.includes(key)) {
      // Deterministic tiny offset from street length so different addresses get realistic distances (1–8 km)
      const jitter = ((normalized.length % 7) - 3) * 0.006;
      return [coords[0] + jitter, coords[1] - jitter];
    }
  }
  return [fallbackLat + 0.025, fallbackLng - 0.018];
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
