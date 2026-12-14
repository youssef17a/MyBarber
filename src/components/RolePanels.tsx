import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  Heart,
  MapPin,
  MessageSquare,
  Navigation,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Store,
  Trash2,
  User,
} from 'lucide-react';
import {
  AuthUser,
  BookingRow,
  ChatLaunchTarget,
  ClientWaitlistEntry,
  PaymentMethodCode,
  PaymentRecord,
  PortfolioItem,
  PromotionItem,
  ReviewItem,
  ServiceItem,
} from '../types';
import { apiFetch, formatEur, safeImageUrl } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { AppRoute } from './Navbar';
import { BookingTarget } from './BookingModal';
import { InteractiveMap } from './InteractiveMap';

export interface ClientDashboardData {
  favoriteShops: Array<{
    favorite_id: string;
    id: string;
    slug: string;
    name: string;
    logo_url: string | null;
    rating_avg: number;
    rating_count: number;
    city: string | null;
    address_line: string | null;
  }>;
  favoritePros: Array<{
    favorite_id: string;
    id: string;
    slug: string;
    display_name: string;
    avatar_url: string | null;
    work_mode: string;
    home_base_city: string;
    rating_avg: number;
    rating_count: number;
  }>;
  waitlist: ClientWaitlistEntry[];
  notifications: Array<{ id: string; title: string; body: string; is_read: number; created_at: string }>;
  payments: Array<PaymentRecord & { service_name?: string; professional_name?: string; booking_starts_at?: string; modality?: string }>;
  coupons: PromotionItem[];
}

export interface ProOverviewData {
  pro: Record<string, unknown>;
  services: ServiceItem[];
  schedules: Array<{
    id: string;
    weekday: number;
    start_time: string;
    end_time: string;
    break_start: string | null;
    break_end: string | null;
  }>;
  blocks: Array<{
    id: string;
    reason: string;
    starts_at: string;
    ends_at: string;
    notes: string | null;
  }>;
  portfolio: PortfolioItem[];
  reviews: ReviewItem[];
  earnings: { gross_cents: number; fee_cents: number; net_cents: number; completed_count: number };
}

const WEEKDAYS_PRO = [
  { weekday: 1, label: 'Lunes' },
  { weekday: 2, label: 'Martes' },
  { weekday: 3, label: 'Miércoles' },
  { weekday: 4, label: 'Jueves' },
  { weekday: 5, label: 'Viernes' },
  { weekday: 6, label: 'Sábado' },
  { weekday: 0, label: 'Domingo' },
];

// =====================================================================
// CLIENT WORKSPACE PANELS
// =====================================================================
interface ClientPanelsProps {
  section: string;
  user: AuthUser;
  bookings: BookingRow[];
  clientData: ClientDashboardData | null;
  onUserUpdate: (u: AuthUser | null) => void;
  onReload: () => Promise<void> | void;
  onExitToPublic: () => void;
  onNavigate?: (r: AppRoute) => void;
  onBook?: (target: BookingTarget) => void;
  onStartChat?: (target: ChatLaunchTarget) => void;
  updateBookingStatus: (bookingId: string, status: string) => Promise<void>;
  notifyOk: (msg: string) => void;
  setErrorMsg: (msg: string) => void;
}

export function ClientWorkspacePanels({
  section,
  user,
  bookings,
  clientData,
  onUserUpdate,
  onReload,
  onExitToPublic,
  onNavigate,
  onBook,
  onStartChat,
  updateBookingStatus,
  notifyOk,
  setErrorMsg,
}: ClientPanelsProps) {
  const { intlLocale } = useI18n();
  const [bookingFilter, setBookingFilter] = useState<'all' | 'upcoming' | 'completed' | 'canceled'>('all');
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const [fullName, setFullName] = useState(user.fullName || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [defaultCity, setDefaultCity] = useState(user.defaultCity || 'Madrid');
  const [cutNotes, setCutNotes] = useState(user.preferredCutNotes || '');
  const [copiedCoupon, setCopiedCoupon] = useState<string | null>(null);

  useEffect(() => {
    setFullName(user.fullName || '');
    setPhone(user.phone || '');
    setDefaultCity(user.defaultCity || 'Madrid');
    setCutNotes(user.preferredCutNotes || '');
  }, [user]);

  const handleRebook = async (b: BookingRow) => {
    if (!onBook) return;
    try {
      const detail = await apiFetch<{
        pro: Record<string, unknown>;
        services: ServiceItem[];
        shops: Array<{ barbershop_id: string; barbershop_name: string; branch_id: string }>;
      }>(`/professionals/${b.professional_slug}`);
      const primaryShop = detail.shops?.[0];
      const supportsHome = Boolean(detail.pro.home_service_enabled);
      const supportsShop = Boolean(primaryShop) || String(detail.pro.work_mode || 'shop') !== 'home';
      onBook({
        barbershopId: b.barbershop_id || primaryShop?.barbershop_id || null,
        barbershopName: b.barbershop_name || primaryShop?.barbershop_name || null,
        branchId: b.branch_id || primaryShop?.branch_id || null,
        branchName: b.branch_name || null,
        professionalId: b.professional_id,
        professionalName: b.professional_name,
        supportsShop,
        supportsHome,
        services: detail.services,
        preselectedServiceId: b.service_id,
      });
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleBookFavoritePro = async (slug: string) => {
    if (!onBook) return;
    try {
      const detail = await apiFetch<{
        pro: Record<string, unknown>;
        services: ServiceItem[];
        shops: Array<{ barbershop_id: string; barbershop_name: string; branch_id: string }>;
      }>(`/professionals/${slug}`);
      const primaryShop = detail.shops?.[0];
      const supportsHome = Boolean(detail.pro.home_service_enabled);
      const supportsShop = Boolean(primaryShop) || String(detail.pro.work_mode || 'shop') !== 'home';
      onBook({
        barbershopId: primaryShop?.barbershop_id || null,
        barbershopName: primaryShop?.barbershop_name || null,
        branchId: primaryShop?.branch_id || null,
        branchName: null,
        professionalId: String(detail.pro.id),
        professionalName: String(detail.pro.display_name),
        supportsShop,
        supportsHome,
        services: detail.services,
      });
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const submitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewBookingId) return;
    try {
      await apiFetch('/reviews', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: reviewBookingId,
          overallRating: reviewRating,
          qualityRating: reviewRating,
          punctualityRating: reviewRating,
          valueRating: reviewRating,
          hygieneRating: reviewRating,
          comment: reviewComment,
        }),
      });
      setReviewBookingId(null);
      setReviewComment('');
      notifyOk('Valoración verificada publicada.');
      await onReload();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const downloadGdprExport = async () => {
    try {
      const data = await apiFetch<unknown>('/client/gdpr-export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mybarber-datos-rgpd-${user.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notifyOk('Exportación RGPD descargada.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  // ---------------- 1. MIS RESERVAS Y LISTA DE ESPERA ----------------
  if (section === 'client_bookings') {
    const filtered = bookings.filter((b) => {
      if (bookingFilter === 'upcoming') return ['pending', 'confirmed', 'in_progress'].includes(b.status);
      if (bookingFilter === 'completed') return b.status === 'completed';
      if (bookingFilter === 'canceled') return ['canceled', 'no_show', 'refunded'].includes(b.status);
      return true;
    });

    return (
      <div className="space-y-6">
        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold text-[#121316]">Historial y Próximas Citas</h2>
              <p className="text-xs text-[#525866]">Repite tus citas favoritas en 1 clic, chatea con tu barbero o valora tu experiencia.</p>
            </div>
            <div className="inline-flex border border-[#D8D7D2] rounded-lg overflow-hidden bg-[#F8F8F7] text-xs">
              {(
                [
                  { id: 'all', label: `Todas (${bookings.length})` },
                  { id: 'upcoming', label: 'Próximas' },
                  { id: 'completed', label: 'Completadas' },
                  { id: 'canceled', label: 'Canceladas' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setBookingFilter(t.id)}
                  className={`px-3 py-1.5 font-medium cursor-pointer ${
                    bookingFilter === t.id ? 'bg-[#121316] text-white' : 'text-[#525866] hover:text-[#121316]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-[#525866]">No hay reservas en esta vista.</p>
              <button type="button" onClick={onExitToPublic} className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
                Explorar barberías y reservar
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#F0EFEA]">
              {filtered.map((b) => (
                <div key={b.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-medium text-sm text-[#121316]">
                      <span className="font-mono-num text-[#9A6B2F]">{b.booking_code}</span> · {b.service_name} con {b.professional_name}
                    </p>
                    <p className="text-xs text-[#525866] font-mono-num">
                      {new Date(b.starts_at).toLocaleString(intlLocale)} ·{' '}
                      {b.modality === 'home' ? `Domicilio (${b.home_address})` : `${b.barbershop_name || ''} ${b.seat_name || ''}`}
                    </p>
                    <p className="text-xs text-[#525866]">
                      Estado: <span className="font-semibold text-[#121316]">{b.status}</span> · Importe:{' '}
                      <span className="font-mono-num font-semibold text-[#121316]">{formatEur(b.total_cents)}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onBook && (
                      <button
                        type="button"
                        onClick={() => handleRebook(b)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF7F2] border border-[#E8DFD1] text-[#9A6B2F] text-xs font-medium rounded-lg hover:border-[#9A6B2F] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Repetir
                      </button>
                    )}
                    {onStartChat && (
                      <button
                        type="button"
                        onClick={() =>
                          onStartChat({
                            bookingId: b.id,
                            contextType: 'booking',
                            contextLabel: `${b.booking_code} · ${b.professional_name}`,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D8D7D2] text-[#121316] text-xs font-medium rounded-lg hover:border-[#121316] cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" /> Mensaje
                      </button>
                    )}
                    {b.status === 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => updateBookingStatus(b.id, 'canceled')}
                        className="px-3 py-1.5 border border-[#DC2626] text-[#DC2626] text-xs font-medium rounded-lg hover:bg-red-50 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    )}
                    {b.status === 'completed' && !b.has_review && (
                      <button
                        type="button"
                        onClick={() => setReviewBookingId(b.id)}
                        className="px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                      >
                        Valorar cita
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {reviewBookingId && (
            <form onSubmit={submitReview} className="p-5 bg-[#F8F8F7] border-t border-[#E6E5E1] space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#121316]">Publicar valoración verificada</h3>
              <div className="flex items-center gap-3">
                <label className="text-xs text-[#525866]">Estrellas (1–5):</label>
                <select value={reviewRating} onChange={(e) => setReviewRating(Number(e.target.value))} className="px-2 py-1 text-xs bg-white border border-[#D8D7D2] rounded">
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>{n} estrellas</option>
                  ))}
                </select>
              </div>
              <textarea
                required
                rows={2}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Describe puntualidad, calidad del corte e higiene..."
                className="w-full p-2.5 text-sm bg-white border border-[#D8D7D2] rounded-lg"
              />
              <div className="flex gap-2">
                <button type="submit" className="px-4 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
                  Enviar valoración
                </button>
                <button type="button" onClick={() => setReviewBookingId(null)} className="px-3 py-1.5 text-xs text-[#525866] cursor-pointer">
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Waitlist entries */}
        {clientData && (
          <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E5E1] flex items-center justify-between">
              <div>
                <h3 className="font-display font-semibold text-[#121316]">Lista de Espera Inteligente</h3>
                <p className="text-xs text-[#525866]">Te avisamos automáticamente si se cancela un turno en la fecha elegida.</p>
              </div>
              <span className="text-xs font-mono-num text-[#525866]">{clientData.waitlist.length} alertas</span>
            </div>
            {clientData.waitlist.length === 0 ? (
              <p className="p-5 text-xs text-[#525866]">No tienes alertas activas en lista de espera.</p>
            ) : (
              <div className="divide-y divide-[#F0EFEA]">
                {clientData.waitlist.map((w) => (
                  <div key={w.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-[#121316]">
                        {w.service_name} con {w.professional_name}
                      </p>
                      <p className="text-[#525866] font-mono-num">
                        Fecha objetivo: {w.target_date} · Estado:{' '}
                        <span className={w.status === 'notified' ? 'text-[#15803D] font-semibold' : 'text-[#9A6B2F]'}>
                          {w.status === 'notified' ? 'Hueco liberado (notificado)' : 'En espera'}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {onBook && (
                        <button
                          type="button"
                          onClick={() => handleBookFavoritePro(w.professional_slug)}
                          className="px-3 py-1.5 bg-[#121316] text-white rounded-lg cursor-pointer"
                        >
                          Comprobar huecos
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/client/waitlist/${w.id}`, { method: 'DELETE' });
                            notifyOk('Alerta eliminada de la lista de espera.');
                            await onReload();
                          } catch (err) {
                            setErrorMsg((err as Error).message);
                          }
                        }}
                        className="px-2.5 py-1.5 border border-[#D8D7D2] text-[#DC2626] rounded-lg hover:bg-red-50 cursor-pointer"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ---------------- 2. MIS FAVORITOS ----------------
  if (section === 'client_favorites') {
    const shops = clientData?.favoriteShops || [];
    const pros = clientData?.favoritePros || [];

    const removeFav = async (targetType: 'barbershop' | 'professional', targetId: string) => {
      try {
        await apiFetch('/favorites/toggle', { method: 'POST', body: JSON.stringify({ targetType, targetId }) });
        notifyOk('Eliminado de tus favoritos.');
        await onReload();
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    };

    return (
      <div className="space-y-6">
        <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
              <Store className="w-4 h-4 text-[#9A6B2F]" /> Barberías Favoritas ({shops.length})
            </h2>
            <button type="button" onClick={onExitToPublic} className="text-xs text-[#9A6B2F] hover:underline cursor-pointer">
              Explorar más barberías
            </button>
          </div>
          {shops.length === 0 ? (
            <p className="text-xs text-[#525866]">Aún no has guardado ninguna barbería con el corazón en el marketplace.</p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {shops.map((s) => (
                <div key={s.id} className="p-4 border border-[#E6E5E1] rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {safeImageUrl(s.logo_url) ? (
                      <img src={safeImageUrl(s.logo_url)} alt={s.name} className="w-12 h-12 rounded-lg object-cover border border-[#E6E5E1]" />
                    ) : (
                      <div className="w-12 h-12 rounded-lg bg-[#F3F2EF] flex items-center justify-center font-bold text-[#9A6B2F]">
                        {s.name[0]}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#121316] truncate">{s.name}</p>
                      <p className="text-xs text-[#525866] truncate">{s.city || ''} · ★ {s.rating_avg.toFixed(1)} ({s.rating_count})</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate({ view: 'shop', slug: s.slug })}
                        className="px-2.5 py-1.5 bg-[#121316] text-white text-xs rounded-lg cursor-pointer"
                      >
                        Ver
                      </button>
                    )}
                    {onStartChat && (
                      <button
                        type="button"
                        onClick={() => onStartChat({ barbershopId: s.id, contextType: 'barbershop', contextLabel: s.name })}
                        className="p-1.5 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                        title="Mensaje"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeFav('barbershop', s.id)}
                      className="p-1.5 border border-red-200 text-[#DC2626] rounded-lg hover:bg-red-50 cursor-pointer"
                      title="Quitar favorito"
                    >
                      <Heart className="w-3.5 h-3.5 fill-current" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 space-y-4">
          <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
            <Scissors className="w-4 h-4 text-[#9A6B2F]" /> Peluqueros Favoritos ({pros.length})
          </h2>
          {pros.length === 0 ? (
            <p className="text-xs text-[#525866]">Guarda tus barberos preferidos para reservar con ellos en segundos.</p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {pros.map((p) => (
                <div key={p.id} className="p-4 border border-[#E6E5E1] rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {safeImageUrl(p.avatar_url) ? (
                      <img src={safeImageUrl(p.avatar_url)} alt={p.display_name} className="w-12 h-12 rounded-full object-cover border border-[#E6E5E1]" />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[#F3F2EF] flex items-center justify-center font-bold text-[#9A6B2F]">
                        {p.display_name[0]}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#121316] truncate">{p.display_name}</p>
                      <p className="text-xs text-[#525866] truncate">
                        {p.home_base_city} · ★ {p.rating_avg.toFixed(1)} ({p.rating_count})
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onBook && (
                      <button
                        type="button"
                        onClick={() => handleBookFavoritePro(p.slug)}
                        className="px-2.5 py-1.5 bg-[#121316] text-white text-xs rounded-lg cursor-pointer"
                      >
                        Reservar
                      </button>
                    )}
                    {onStartChat && (
                      <button
                        type="button"
                        onClick={() => onStartChat({ professionalId: p.id, contextType: 'professional', contextLabel: p.display_name })}
                        className="p-1.5 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer"
                        title="Mensaje"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeFav('professional', p.id)}
                      className="p-1.5 border border-red-200 text-[#DC2626] rounded-lg hover:bg-red-50 cursor-pointer"
                      title="Quitar favorito"
                    >
                      <Heart className="w-3.5 h-3.5 fill-current" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---------------- 3. MIS PAGOS Y RECIBOS ----------------
  if (section === 'client_payments') {
    const payments = clientData?.payments || [];
    const totalPaidCents = payments.filter((p) => p.status === 'succeeded').reduce((sum, p) => sum + p.amount_cents, 0);
    const totalRefundedCents = payments.filter((p) => p.status === 'refunded').reduce((sum, p) => sum + p.amount_cents, 0);

    const downloadReceipt = (py: ClientDashboardData['payments'][number]) => {
      const lines = [
        'RECIBO DE PAGO MYBARBER',
        '========================================',
        `Referencia pago: ${py.id}`,
        `Código de reserva: ${py.booking_code || '-'}`,
        `Fecha: ${new Date(py.created_at).toLocaleString(intlLocale)}`,
        `Establecimiento / Barbero: ${py.barbershop_name || 'A domicilio'} · ${py.professional_name || ''}`,
        `Servicio: ${py.service_name || '-'}`,
        `Pasarela: ${py.provider.toUpperCase()} (${py.provider_intent_id || 'local'})`,
        `Importe: ${formatEur(py.amount_cents)}`,
        `Estado: ${py.status === 'succeeded' ? 'PAGADO' : py.status.toUpperCase()}`,
      ].join('\n');
      const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `recibo-${py.booking_code || py.id}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    };

    return (
      <div className="space-y-6">
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Pagos registrados</p>
            <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{formatEur(totalPaidCents)}</p>
          </div>
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Reembolsos recibidos</p>
            <p className="font-mono-num text-2xl font-bold text-[#15803D] mt-1">{formatEur(totalRefundedCents)}</p>
          </div>
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Operaciones registradas</p>
            <p className="font-mono-num text-2xl font-bold text-[#9A6B2F] mt-1">{payments.length}</p>
          </div>
        </div>

        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1]">
            <h2 className="font-display font-semibold text-[#121316]">Historial de Pagos y Recibos</h2>
          </div>
          {payments.length === 0 ? (
            <p className="p-6 text-xs text-[#525866] text-center">
              Sin cobros online registrados. Las citas se abonan presencialmente (Efectivo, Tarjeta o Bizum) al acudir al servicio.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8F8F7] border-b border-[#E6E5E1] text-[#525866]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Fecha</th>
                    <th className="py-2.5 px-4 font-medium">Cita / Servicio</th>
                    <th className="py-2.5 px-4 font-medium">Barbería / Barbero</th>
                    <th className="py-2.5 px-4 font-medium text-right">Importe</th>
                    <th className="py-2.5 px-4 font-medium">Estado</th>
                    <th className="py-2.5 px-4 font-medium text-right">Recibo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EFEA]">
                  {payments.map((py) => (
                    <tr key={py.id}>
                      <td className="py-2.5 px-4 font-mono-num text-[#525866] whitespace-nowrap">
                        {new Date(py.created_at).toLocaleDateString(intlLocale)}
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-mono-num font-semibold text-[#121316]">{py.booking_code || py.id}</p>
                        <p className="text-[11px] text-[#525866]">{py.service_name || '-'}</p>
                      </td>
                      <td className="py-2.5 px-4 text-[#525866]">
                        {py.barbershop_name || 'A domicilio'} · {py.professional_name || ''}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#121316]">
                        {formatEur(py.amount_cents)}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            py.status === 'succeeded'
                              ? 'bg-emerald-50 text-[#15803D]'
                              : py.status === 'refunded'
                              ? 'bg-red-50 text-[#DC2626]'
                              : 'bg-[#F3F2EF] text-[#525866]'
                          }`}
                        >
                          {py.status === 'succeeded' ? 'Pagado' : py.status === 'refunded' ? 'Reembolsado' : py.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => downloadReceipt(py)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#D8D7D2] rounded hover:border-[#121316] cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> Recibo
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---------------- 4. MI PERFIL, FIDELIDAD, CUPONES Y RGPD ----------------
  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/client/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          phone,
          defaultCity,
          preferredCutNotes: cutNotes,
        }),
      });
      onUserUpdate({
        ...user,
        fullName: fullName.trim() || user.fullName,
        phone: phone.trim(),
        defaultCity: defaultCity.trim(),
        preferredCutNotes: cutNotes,
      });
      notifyOk('Perfil y preferencias de corte guardados.');
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-1">
          <p className="text-xs text-[#525866]">Puntos de fidelidad acumulados (+25 pts por cita completada)</p>
          <p className="font-mono-num text-3xl font-bold text-[#121316]">{user.loyaltyPoints} pts</p>
        </div>
        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#121316]">Portabilidad RGPD</p>
            <p className="text-xs text-[#525866] mt-0.5">Descarga tu perfil, reservas y reseñas en JSON.</p>
          </div>
          <button type="button" onClick={downloadGdprExport} className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#121316] text-xs font-medium rounded-lg cursor-pointer shrink-0">
            <Download className="w-3.5 h-3.5" /> Exportar
          </button>
        </div>
      </div>

      <form onSubmit={saveProfile} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
        <h3 className="font-display font-semibold text-[#121316] flex items-center gap-2">
          <User className="w-4 h-4 text-[#9A6B2F]" /> Mi Perfil y Notas de Corte para tu Barbero
        </h3>
        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[#525866] mb-1">Nombre completo</label>
            <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
          </div>
          <div>
            <label className="block text-[#525866] mb-1">Teléfono</label>
            <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
          </div>
          <div>
            <label className="block text-[#525866] mb-1">Ciudad habitual</label>
            <input type="text" value={defaultCity} onChange={(e) => setDefaultCity(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
          </div>
        </div>
        <div>
          <label className="block text-xs text-[#525866] mb-1">Notas de corte habituales (visibles para tu peluquero al reservar)</label>
          <textarea
            rows={2}
            value={cutNotes}
            onChange={(e) => setCutNotes(e.target.value)}
            placeholder="Ej. Degradado medio a cero, textura superior con tijera..."
            className="w-full p-2.5 text-sm border border-[#D8D7D2] rounded-lg"
          />
        </div>
        <button type="submit" className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
          Guardar perfil y preferencias
        </button>
      </form>

      {clientData && clientData.coupons.length > 0 && (
        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
          <h3 className="font-display font-semibold text-[#121316]">Cupones y Promociones Vigentes ({clientData.coupons.length})</h3>
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            {clientData.coupons.map((cp) => (
              <div key={cp.id} className="p-3 bg-[#FAF7F2] border border-[#E8DFD1] rounded-lg flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#121316]">{cp.title}</p>
                  <p className="text-[#525866]">
                    {cp.barbershop_name || cp.professional_name || 'Promoción'} · -{cp.discount_percent}%
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(cp.coupon_code).catch(() => {});
                    setCopiedCoupon(cp.coupon_code);
                    setTimeout(() => setCopiedCoupon(null), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#D8D7D2] rounded font-mono-num font-bold text-[#9A6B2F] cursor-pointer"
                >
                  {copiedCoupon === cp.coupon_code ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                  {cp.coupon_code}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {clientData && (
        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-[#121316]">Notificaciones recientes</h3>
            <button
              type="button"
              onClick={async () => {
                try {
                  await apiFetch('/client/notifications/read-all', { method: 'POST' });
                  await onReload();
                } catch (err) {
                  setErrorMsg((err as Error).message);
                }
              }}
              className="text-xs text-[#9A6B2F] cursor-pointer"
            >
              Marcar leídas
            </button>
          </div>
          <div className="divide-y divide-[#F0EFEA]">
            {clientData.notifications.length === 0 ? (
              <p className="py-3 text-xs text-[#525866]">No tienes notificaciones nuevas.</p>
            ) : (
              clientData.notifications.map((n) => (
                <div key={n.id} className="py-2.5 text-xs flex items-start justify-between gap-2">
                  <div>
                    <p className={`font-medium ${n.is_read ? 'text-[#525866]' : 'text-[#121316]'}`}>{n.title}</p>
                    <p className="text-[#525866]">{n.body}</p>
                  </div>
                  <span className="text-[11px] font-mono-num text-[#6B7280] shrink-0">
                    {new Date(n.created_at).toLocaleDateString(intlLocale)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// =====================================================================
// BARBER / INDEPENDENT PRO WORKSPACE PANELS
// =====================================================================
interface ProPanelsProps {
  section: string;
  bookings: BookingRow[];
  proData: ProOverviewData;
  onReload: () => Promise<void> | void;
  onStartChat?: (target: ChatLaunchTarget) => void;
  updateBookingStatus: (bookingId: string, status: string) => Promise<void>;
  notifyOk: (msg: string) => void;
  setErrorMsg: (msg: string) => void;
}

export function ProWorkspacePanels({
  section,
  bookings,
  proData,
  onReload,
  onStartChat,
  updateBookingStatus,
  notifyOk,
  setErrorMsg,
}: ProPanelsProps) {
  const { intlLocale } = useI18n();
  const [agendaFilter, setAgendaFilter] = useState<'today' | 'upcoming' | 'completed' | 'all'>('upcoming');

  // Profile & Home coverage state
  const [displayName, setDisplayName] = useState(String(proData.pro.display_name || ''));
  const [proPhone, setProPhone] = useState(String(proData.pro.phone || ''));
  const [yearsExp, setYearsExp] = useState(String(proData.pro.years_experience || 3));
  const [bio, setBio] = useState(String(proData.pro.bio || ''));
  const [specialtiesStr, setSpecialtiesStr] = useState(() => {
    try {
      return (JSON.parse(String(proData.pro.specialties_json || '[]')) as string[]).join(', ');
    } catch {
      return '';
    }
  });
  const parseProMethods = (raw: unknown): PaymentMethodCode[] => {
    if (Array.isArray(raw)) {
      const valid = raw.filter((m): m is PaymentMethodCode => m === 'cash' || m === 'card' || m === 'bizum');
      if (valid.length > 0) return valid;
    }
    return ['cash', 'card', 'bizum'];
  };

  const [homeEnabled, setHomeEnabled] = useState(Boolean(proData.pro.home_service_enabled));
  const [homeCity, setHomeCity] = useState(String(proData.pro.home_base_city || 'Madrid'));
  const [homeLat, setHomeLat] = useState(() => {
    const n = Number(proData.pro.home_base_lat);
    return Number.isFinite(n) && n !== 0 ? n : 40.4168;
  });
  const [homeLng, setHomeLng] = useState(() => {
    const n = Number(proData.pro.home_base_lng);
    return Number.isFinite(n) && n !== 0 ? n : -3.7038;
  });
  const [locatingProBase, setLocatingProBase] = useState(false);
  const [homeRadius, setHomeRadius] = useState(Number(proData.pro.max_radius_km || 12));
  const [homeFeeEur, setHomeFeeEur] = useState(String(Number(proData.pro.travel_fee_cents || 800) / 100));
  const [homeZonesStr, setHomeZonesStr] = useState(() => {
    try {
      return (JSON.parse(String(proData.pro.coverage_zones_json || '[]')) as string[]).join(', ');
    } catch {
      return '';
    }
  });
  const [acceptedMethods, setAcceptedMethods] = useState<PaymentMethodCode[]>(() =>
    parseProMethods(proData.pro.accepted_payment_methods)
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Services state
  const [newSvcName, setNewSvcName] = useState('');
  const [newSvcCat, setNewSvcCat] = useState('Degradados');
  const [newSvcPrice, setNewSvcPrice] = useState('25');
  const [newSvcMins, setNewSvcMins] = useState('45');
  const [newSvcModality, setNewSvcModality] = useState(String(proData.pro.work_mode || 'home') === 'shop' ? 'shop' : 'home');
  const [editingSvcId, setEditingSvcId] = useState<string | null>(null);
  const [esName, setEsName] = useState('');
  const [esPrice, setEsPrice] = useState('');
  const [esMins, setEsMins] = useState('');

  // Weekly schedule & blocks state
  const [schedDays, setSchedDays] = useState(() =>
    WEEKDAYS_PRO.map((w) => {
      const m = proData.schedules.find((s) => s.weekday === w.weekday);
      return {
        weekday: w.weekday,
        label: w.label,
        enabled: Boolean(m),
        start_time: m?.start_time || '09:30',
        end_time: m?.end_time || '20:30',
        break_start: m?.break_start || '14:00',
        break_end: m?.break_end || '15:00',
      };
    })
  );
  const [blockReason, setBlockReason] = useState('Descanso / Personal');
  const [blockDate, setBlockDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [blockStartHm, setBlockStartHm] = useState('09:00');
  const [blockEndHm, setBlockEndHm] = useState('14:00');
  const [blockNotes, setBlockNotes] = useState('');

  // Portfolio state
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCat, setUploadCat] = useState('Degradados');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  useEffect(() => {
    setDisplayName(String(proData.pro.display_name || ''));
    setYearsExp(String(proData.pro.years_experience || 3));
    setBio(String(proData.pro.bio || ''));
    setHomeEnabled(Boolean(proData.pro.home_service_enabled));
    setHomeCity(String(proData.pro.home_base_city || 'Madrid'));
    setHomeRadius(Number(proData.pro.max_radius_km || 12));
    setHomeFeeEur(String(Number(proData.pro.travel_fee_cents || 800) / 100));
    setAcceptedMethods(parseProMethods(proData.pro.accepted_payment_methods));
    setSchedDays(
      WEEKDAYS_PRO.map((w) => {
        const m = proData.schedules.find((s) => s.weekday === w.weekday);
        return {
          weekday: w.weekday,
          label: w.label,
          enabled: Boolean(m),
          start_time: m?.start_time || '09:30',
          end_time: m?.end_time || '20:30',
          break_start: m?.break_start || '14:00',
          break_end: m?.break_end || '15:00',
        };
      })
    );
  }, [proData]);

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (agendaFilter === 'today') return b.starts_at.slice(0, 10) === todayPrefix;
      if (agendaFilter === 'upcoming') return ['pending', 'confirmed', 'in_progress'].includes(b.status);
      if (agendaFilter === 'completed') return b.status === 'completed';
      return true;
    });
  }, [bookings, agendaFilter, todayPrefix]);

  // ---------------- 1. AGENDA Y GANANCIAS ----------------
  if (section === 'pro_agenda') {
    const ratingAvg = Number(proData.pro.rating_avg || 0);
    const ratingCount = Number(proData.pro.rating_count || 0);

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Ingresos netos</p>
            <p className="font-mono-num text-2xl font-bold text-[#15803D] mt-1">{formatEur(proData.earnings.net_cents)}</p>
          </div>
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Comisión plataforma</p>
            <p className="font-mono-num text-2xl font-bold text-[#9A6B2F] mt-1">{formatEur(proData.earnings.fee_cents)}</p>
          </div>
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Servicios completados</p>
            <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{proData.earnings.completed_count}</p>
          </div>
          <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
            <p className="text-xs text-[#525866]">Valoración media</p>
            <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">
              {ratingAvg.toFixed(1)} ★ <span className="text-xs font-normal text-[#525866]">({ratingCount})</span>
            </p>
          </div>
        </div>

        <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E5E1] flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display font-semibold text-[#121316]">Agenda de Citas Asignadas</h2>
            <div className="inline-flex border border-[#D8D7D2] rounded-lg overflow-hidden bg-[#F8F8F7] text-xs">
              {(
                [
                  { id: 'today', label: 'Hoy' },
                  { id: 'upcoming', label: 'Próximas' },
                  { id: 'completed', label: 'Completadas' },
                  { id: 'all', label: `Todas (${bookings.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAgendaFilter(t.id)}
                  className={`px-3 py-1.5 font-medium cursor-pointer ${
                    agendaFilter === t.id ? 'bg-[#121316] text-white' : 'text-[#525866] hover:text-[#121316]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="divide-y divide-[#F0EFEA]">
            {filteredBookings.length === 0 ? (
              <p className="p-6 text-sm text-[#525866] text-center">No hay citas en este filtro.</p>
            ) : (
              filteredBookings.map((b) => (
                <div key={b.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs space-y-1">
                    <p className="font-semibold text-[#121316] text-sm">
                      <span className="font-mono-num text-[#9A6B2F]">{b.booking_code}</span> · {b.client_name} · {b.service_name}
                    </p>
                    <p className="font-mono-num text-[#525866]">
                      {new Date(b.starts_at).toLocaleString(intlLocale)} ·{' '}
                      {b.modality === 'home' ? `Domicilio: ${b.home_address}` : `${b.barbershop_name || 'En local'} ${b.seat_name || ''}`}
                    </p>
                    {(b.client_cut_notes || b.client_notes) && (
                      <p className="text-[#9A6B2F] bg-[#FAF7F2] px-2 py-1 rounded inline-block">
                        Notas cliente: {b.client_notes || b.client_cut_notes}
                      </p>
                    )}
                    <p className="text-[#525866]">
                      Estado: <span className="font-semibold text-[#121316]">{b.status}</span> · Neto:{' '}
                      <span className="font-mono-num font-semibold text-[#15803D]">{formatEur(b.seller_net_cents)}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {onStartChat && (
                      <button
                        type="button"
                        onClick={() =>
                          onStartChat({
                            bookingId: b.id,
                            contextType: 'booking',
                            contextLabel: `${b.booking_code} · ${b.client_name}`,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8D7D2] text-[#121316] text-xs font-medium rounded-lg hover:border-[#121316] cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" /> Mensaje
                      </button>
                    )}
                    {b.status === 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => updateBookingStatus(b.id, 'in_progress')}
                        className="px-2.5 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer"
                      >
                        Iniciar
                      </button>
                    )}
                    {(b.status === 'confirmed' || b.status === 'in_progress') && (
                      <button
                        type="button"
                        onClick={() => updateBookingStatus(b.id, 'completed')}
                        className="px-2.5 py-1.5 bg-[#15803D] text-white text-xs font-medium rounded-lg cursor-pointer"
                      >
                        Completar
                      </button>
                    )}
                    {b.status === 'confirmed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => updateBookingStatus(b.id, 'no_show')}
                          className="px-2.5 py-1.5 border border-[#D8D7D2] text-[#B45309] text-xs font-medium rounded-lg cursor-pointer"
                        >
                          No asistió
                        </button>
                        <button
                          type="button"
                          onClick={() => updateBookingStatus(b.id, 'canceled')}
                          className="px-2.5 py-1.5 border border-[#DC2626] text-[#DC2626] text-xs font-medium rounded-lg cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---------------- 2. HORARIO SEMANAL Y BLOQUEOS ----------------
  if (section === 'pro_schedule') {
    const saveWeeklySchedule = async () => {
      try {
        await apiFetch('/pro/schedules', {
          method: 'PUT',
          body: JSON.stringify({
            days: schedDays.map((d) => ({
              weekday: d.weekday,
              enabled: d.enabled,
              start_time: d.start_time,
              end_time: d.end_time,
              break_start: d.break_start || null,
              break_end: d.break_end || null,
            })),
          }),
        });
        notifyOk('Tu horario semanal ha sido actualizado.');
        await onReload();
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    };

    const createBlock = async (e: FormEvent) => {
      e.preventDefault();
      try {
        await apiFetch('/pro/blocks', {
          method: 'POST',
          body: JSON.stringify({
            reason: blockReason,
            startsAt: new Date(`${blockDate}T${blockStartHm}:00`).toISOString(),
            endsAt: new Date(`${blockDate}T${blockEndHm}:00`).toISOString(),
            notes: blockNotes,
          }),
        });
        setBlockNotes('');
        notifyOk('Bloqueo de agenda guardado.');
        await onReload();
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    };

    return (
      <div className="space-y-6">
        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#9A6B2F]" /> Mi Horario Semanal de Disponibilidad
              </h2>
              <p className="text-xs text-[#525866]">Define tus días activos, hora de entrada/salida y pausa de comida.</p>
            </div>
            <button type="button" onClick={saveWeeklySchedule} className="px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">
              Guardar horario semanal
            </button>
          </div>
          <div className="divide-y divide-[#F0EFEA] text-xs">
            {schedDays.map((d, idx) => (
              <div key={d.weekday} className="py-2.5 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 w-28 font-medium text-[#121316] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={d.enabled}
                    onChange={(e) => {
                      const next = [...schedDays];
                      next[idx] = { ...d, enabled: e.target.checked };
                      setSchedDays(next);
                    }}
                  />
                  {d.label}
                </label>
                {d.enabled ? (
                  <div className="flex flex-wrap items-center gap-2 font-mono-num">
                    <span className="text-[#525866]">Jornada:</span>
                    <input
                      type="time"
                      value={d.start_time}
                      onChange={(e) => {
                        const next = [...schedDays];
                        next[idx] = { ...d, start_time: e.target.value };
                        setSchedDays(next);
                      }}
                      className="px-2 py-1 border border-[#D8D7D2] rounded"
                    />
                    <span>a</span>
                    <input
                      type="time"
                      value={d.end_time}
                      onChange={(e) => {
                        const next = [...schedDays];
                        next[idx] = { ...d, end_time: e.target.value };
                        setSchedDays(next);
                      }}
                      className="px-2 py-1 border border-[#D8D7D2] rounded"
                    />
                    <span className="text-[#525866] ml-2">Descanso:</span>
                    <input
                      type="time"
                      value={d.break_start}
                      onChange={(e) => {
                        const next = [...schedDays];
                        next[idx] = { ...d, break_start: e.target.value };
                        setSchedDays(next);
                      }}
                      className="px-2 py-1 border border-[#D8D7D2] rounded"
                    />
                    <span>a</span>
                    <input
                      type="time"
                      value={d.break_end}
                      onChange={(e) => {
                        const next = [...schedDays];
                        next[idx] = { ...d, break_end: e.target.value };
                        setSchedDays(next);
                      }}
                      className="px-2 py-1 border border-[#D8D7D2] rounded"
                    />
                  </div>
                ) : (
                  <span className="text-[#6B7280]">Día libre / No disponible</span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <form onSubmit={createBlock} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3 text-xs">
            <h3 className="font-display font-semibold text-sm text-[#121316]">Bloquear Tramo o Día (Vacaciones / Ausencia)</h3>
            <input
              type="text"
              required
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="Motivo del bloqueo"
              className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
            />
            <div className="grid grid-cols-3 gap-2">
              <input type="date" required value={blockDate} onChange={(e) => setBlockDate(e.target.value)} className="px-2.5 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
              <input type="time" required value={blockStartHm} onChange={(e) => setBlockStartHm(e.target.value)} className="px-2.5 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
              <input type="time" required value={blockEndHm} onChange={(e) => setBlockEndHm(e.target.value)} className="px-2.5 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
            </div>
            <input
              type="text"
              value={blockNotes}
              onChange={(e) => setBlockNotes(e.target.value)}
              placeholder="Notas opcionales"
              className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg"
            />
            <button type="submit" className="px-4 py-2 bg-[#121316] text-white font-medium rounded-lg cursor-pointer">
              Añadir bloqueo
            </button>
          </form>

          <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3 text-xs">
            <h3 className="font-display font-semibold text-sm text-[#121316]">Bloqueos Activos ({proData.blocks.length})</h3>
            {proData.blocks.length === 0 ? (
              <p className="text-[#525866]">No tienes bloqueos programados.</p>
            ) : (
              <div className="divide-y divide-[#F0EFEA] max-h-60 overflow-y-auto">
                {proData.blocks.map((bl) => (
                  <div key={bl.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-[#121316]">{bl.reason}</p>
                      <p className="font-mono-num text-[#525866]">
                        {new Date(bl.starts_at).toLocaleString(intlLocale, { dateStyle: 'short', timeStyle: 'short' })} →{' '}
                        {new Date(bl.ends_at).toLocaleTimeString(intlLocale, { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiFetch(`/pro/blocks/${bl.id}`, { method: 'DELETE' });
                          notifyOk('Bloqueo eliminado.');
                          await onReload();
                        } catch (err) {
                          setErrorMsg((err as Error).message);
                        }
                      }}
                      className="p-1.5 border border-red-200 text-[#DC2626] rounded hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---------------- 3. PERFIL, SERVICIOS Y DOMICILIO ----------------
  if (section === 'pro_services') {
    const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setUploadingAvatar(true);
      try {
        const fd = new FormData();
        fd.append('file', file);
        await apiFetch('/pro/avatar', { method: 'POST', body: fd });
        notifyOk('Foto profesional actualizada.');
        await onReload();
      } catch (err) {
        setErrorMsg((err as Error).message);
      } finally {
        setUploadingAvatar(false);
      }
    };

    const locateProBase = async () => {
      const zoneHint = homeZonesStr.split(',')[0]?.trim() || '';
      if (!homeCity.trim() && !zoneHint) {
        setErrorMsg('Introduce tu ciudad base o zona para localizarla.');
        return;
      }
      setLocatingProBase(true);
      try {
        const geo = await apiFetch<{
          lat: number;
          lng: number;
          formattedAddress?: string;
          quotaExceeded?: boolean;
        }>('/geocode', {
          method: 'POST',
          body: JSON.stringify({ addressLine: zoneHint, city: homeCity }),
        });
        if (geo.quotaExceeded) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setHomeLat(geo.lat);
        setHomeLng(geo.lng);
        notifyOk(
          geo.formattedAddress
            ? `Punto base actualizado a ${geo.formattedAddress}.`
            : 'Punto base actualizado en el mapa.'
        );
      } catch (err) {
        setErrorMsg((err as Error).message);
      } finally {
        setLocatingProBase(false);
      }
    };

    const useGpsForProBase = () => {
      if (!navigator.geolocation) {
        setErrorMsg('Tu navegador no admite geolocalización GPS.');
        return;
      }
      setLocatingProBase(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setHomeLat(Number(pos.coords.latitude.toFixed(6)));
          setHomeLng(Number(pos.coords.longitude.toFixed(6)));
          setLocatingProBase(false);
          notifyOk('Coordenadas GPS fijadas como tu punto base.');
        },
        () => {
          setLocatingProBase(false);
          setErrorMsg('No se pudo obtener tu GPS. Revisa los permisos del navegador.');
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    };

    const saveProProfile = async (e: FormEvent) => {
      e.preventDefault();
      if (acceptedMethods.length === 0) {
        setErrorMsg('Selecciona al menos un método de pago presencial.');
        return;
      }
      try {
        await apiFetch('/pro/profile', {
          method: 'PATCH',
          body: JSON.stringify({
            displayName,
            phone: proPhone,
            yearsExperience: Number(yearsExp || 3),
            specialties: specialtiesStr,
            bio,
            homeServiceEnabled: homeEnabled,
            homeBaseCity: homeCity,
            homeBaseLat: homeLat,
            homeBaseLng: homeLng,
            maxRadiusKm: Number(homeRadius),
            travelFeeCents: Math.round(Number(homeFeeEur) * 100),
            coverageZones: homeZonesStr,
            acceptedPaymentMethods: acceptedMethods,
          }),
        });
        notifyOk('Perfil profesional, cobertura y métodos de pago guardados.');
        await onReload();
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    };

    const createProService = async (e: FormEvent) => {
      e.preventDefault();
      try {
        await apiFetch('/pro/services', {
          method: 'POST',
          body: JSON.stringify({
            name: newSvcName,
            category: newSvcCat,
            durationMinutes: Number(newSvcMins),
            priceCents: Math.round(Number(newSvcPrice) * 100),
            modality: newSvcModality,
          }),
        });
        setNewSvcName('');
        notifyOk('Servicio publicado en tu carta.');
        await onReload();
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    };

    const saveEditService = async (id: string) => {
      try {
        await apiFetch(`/pro/services/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: esName,
            priceCents: Math.round(Number(esPrice) * 100),
            durationMinutes: Number(esMins),
          }),
        });
        setEditingSvcId(null);
        notifyOk('Servicio actualizado.');
        await onReload();
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    };

    return (
      <div className="space-y-6">
        {/* Profile + Avatar + Home Coverage */}
        <form onSubmit={saveProProfile} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#F0EFEA]">
            <div className="flex items-center gap-4">
              {safeImageUrl(String(proData.pro.avatar_url || '')) ? (
                <img src={safeImageUrl(String(proData.pro.avatar_url))} alt={displayName} className="w-16 h-16 rounded-full object-cover border border-[#E6E5E1]" />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[#F3F2EF] flex items-center justify-center font-bold text-lg text-[#9A6B2F]">
                  {displayName[0] || 'B'}
                </div>
              )}
              <div>
                <h2 className="font-display font-semibold text-sm text-[#121316]">Perfil Profesional y Foto</h2>
                <p className="text-[#525866]">Actualiza tu imagen pública, bio y zona de servicio a domicilio.</p>
              </div>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D8D7D2] rounded-lg hover:border-[#121316] cursor-pointer font-medium">
              <Camera className="w-3.5 h-3.5" />
              {uploadingAvatar ? 'Subiendo...' : 'Cambiar foto'}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarChange} className="hidden" />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[#525866] mb-1">Nombre profesional</label>
              <input type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
            </div>
            <div>
              <label className="block text-[#525866] mb-1">Teléfono / WhatsApp</label>
              <input type="tel" value={proPhone} onChange={(e) => setProPhone(e.target.value)} placeholder="+34 600 000 000" className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
            </div>
            <div>
              <label className="block text-[#525866] mb-1">Años de experiencia</label>
              <input type="number" min={0} max={60} value={yearsExp} onChange={(e) => setYearsExp(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
            </div>
            <div>
              <label className="block text-[#525866] mb-1">Especialidades (coma)</label>
              <input type="text" value={specialtiesStr} onChange={(e) => setSpecialtiesStr(e.target.value)} placeholder="Degradados, Barba" className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
            </div>
          </div>

          <div>
            <label className="block text-[#525866] mb-1">Biografía / Presentación</label>
            <textarea rows={2} value={bio} onChange={(e) => setBio(e.target.value)} className="w-full p-2.5 border border-[#D8D7D2] rounded-lg" />
          </div>

          <div className="pt-3 border-t border-[#F0EFEA] space-y-3">
            <label className="flex items-center gap-2 font-semibold text-[#121316] cursor-pointer">
              <input type="checkbox" checked={homeEnabled} onChange={(e) => setHomeEnabled(e.target.checked)} />
              Activar servicio a domicilio (aparecer en la sección A Domicilio)
            </label>
            {homeEnabled && (
              <div className="space-y-3">
                <div className="grid sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[#525866] mb-1">Ciudad base</label>
                    <input type="text" value={homeCity} onChange={(e) => setHomeCity(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-[#525866] mb-1">Radio máximo (km)</label>
                    <input type="number" min={1} max={100} value={homeRadius} onChange={(e) => setHomeRadius(Number(e.target.value))} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
                  </div>
                  <div>
                    <label className="block text-[#525866] mb-1">Desplazamiento (€)</label>
                    <input type="number" min={0} step="0.5" value={homeFeeEur} onChange={(e) => setHomeFeeEur(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
                  </div>
                  <div>
                    <label className="block text-[#525866] mb-1">Barrios / Zonas</label>
                    <input type="text" value={homeZonesStr} onChange={(e) => setHomeZonesStr(e.target.value)} placeholder="Centro, Eixample, Triana..." className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
                  </div>
                </div>

                <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#121316] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#15803D]" />
                      Tu zona de cobertura real ({Number(homeRadius) || 0} km alrededor del pin)
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={locatingProBase}
                        onClick={locateProBase}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#D8D7D2] rounded-lg text-[11px] font-medium hover:border-[#121316] cursor-pointer"
                      >
                        <Search className="w-3 h-3" /> Ubicar ciudad
                      </button>
                      <button
                        type="button"
                        disabled={locatingProBase}
                        onClick={useGpsForProBase}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#D8D7D2] rounded-lg text-[11px] font-medium hover:border-[#121316] cursor-pointer"
                      >
                        <Navigation className="w-3 h-3" /> Usar mi GPS actual
                      </button>
                    </div>
                  </div>
                  <InteractiveMap
                    heightClassName="h-[240px]"
                    defaultZoom={12}
                    showCoverageCircles={true}
                    markers={[
                      {
                        id: String(proData.pro.id || 'pro-base'),
                        kind: 'pro',
                        title: displayName || 'Tu base',
                        subtitle: homeZonesStr || homeCity,
                        city: homeCity,
                        lat: homeLat,
                        lng: homeLng,
                        radiusKm: Number(homeRadius) || 10,
                      },
                    ]}
                    onPickLocation={(lat, lng) => {
                      setHomeLat(lat);
                      setHomeLng(lng);
                    }}
                  />
                  <p className="text-[11px] font-mono-num text-[#525866]">
                    Centro base: {homeLat.toFixed(5)}, {homeLng.toFixed(5)} · Haz clic en el mapa para mover tu punto de salida y pulsa «Guardar perfil».
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#F0EFEA] space-y-2">
            <label className="block font-semibold text-[#121316]">
              Métodos de pago presenciales aceptados
            </label>
            <div className="flex flex-wrap gap-3">
              {(
                [
                  { code: 'cash', label: 'Efectivo' },
                  { code: 'card', label: 'Tarjeta (datáfono)' },
                  { code: 'bizum', label: 'Bizum' },
                ] as const
              ).map((item) => {
                const checked = acceptedMethods.includes(item.code);
                return (
                  <label
                    key={item.code}
                    className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer ${
                      checked ? 'border-[#121316] bg-[#FAF7F2] text-[#121316] font-medium' : 'border-[#D8D7D2] text-[#525866]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setAcceptedMethods((prev) => Array.from(new Set([...prev, item.code])));
                        } else {
                          setAcceptedMethods((prev) => (prev.length > 1 ? prev.filter((m) => m !== item.code) : prev));
                        }
                      }}
                    />
                    <span>{item.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <button type="submit" className="px-4 py-2 bg-[#121316] text-white font-medium rounded-lg cursor-pointer">
            Guardar perfil, cobertura y pagos
          </button>
        </form>

        {/* Add Service + Service List */}
        <div className="grid md:grid-cols-12 gap-6">
          <form onSubmit={createProService} className="md:col-span-5 p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-3 text-xs">
            <h3 className="font-display font-semibold text-sm text-[#121316] flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#9A6B2F]" /> Publicar Nuevo Servicio
            </h3>
            <input type="text" required value={newSvcName} onChange={(e) => setNewSvcName(e.target.value)} placeholder="Nombre del servicio" className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg" />
            <div className="grid grid-cols-2 gap-2">
              <select value={newSvcCat} onChange={(e) => setNewSvcCat(e.target.value)} className="px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg">
                <option value="Degradados">Degradados</option>
                <option value="Barba">Barba</option>
                <option value="Corte Clásico">Corte Clásico</option>
                <option value="Corte Moderno">Corte Moderno</option>
                <option value="Transformación">Transformación</option>
              </select>
              <select value={newSvcModality} onChange={(e) => setNewSvcModality(e.target.value)} className="px-3 py-2 bg-white border border-[#D8D7D2] rounded-lg">
                <option value="home">A domicilio</option>
                <option value="shop">En local</option>
                <option value="both">Local y domicilio</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[#525866] mb-1">Precio (€)</label>
                <input type="number" required min={5} value={newSvcPrice} onChange={(e) => setNewSvcPrice(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
              </div>
              <div>
                <label className="block text-[#525866] mb-1">Duración (min)</label>
                <input type="number" required min={15} step={5} value={newSvcMins} onChange={(e) => setNewSvcMins(e.target.value)} className="w-full px-3 py-2 border border-[#D8D7D2] rounded-lg font-mono-num" />
              </div>
            </div>
            <button type="submit" className="px-4 py-2 bg-[#121316] text-white font-medium rounded-lg cursor-pointer">Añadir servicio</button>
          </form>

          <div className="md:col-span-7 bg-white border border-[#E6E5E1] rounded-xl overflow-hidden text-xs">
            <div className="px-5 py-4 border-b border-[#E6E5E1]">
              <h3 className="font-display font-semibold text-sm text-[#121316]">Mis Servicios Publicados ({proData.services.length})</h3>
            </div>
            <div className="divide-y divide-[#F0EFEA]">
              {proData.services.length === 0 ? (
                <p className="p-5 text-[#525866]">Aún no tienes servicios propios publicados.</p>
              ) : (
                proData.services.map((s) => (
                  <div key={s.id} className="p-4 flex flex-wrap items-center justify-between gap-2">
                    {editingSvcId === s.id ? (
                      <div className="flex flex-wrap items-center gap-2 w-full">
                        <input type="text" value={esName} onChange={(e) => setEsName(e.target.value)} className="flex-1 min-w-[140px] px-2.5 py-1.5 border border-[#D8D7D2] rounded" />
                        <input type="number" value={esPrice} onChange={(e) => setEsPrice(e.target.value)} className="w-20 px-2.5 py-1.5 border border-[#D8D7D2] rounded font-mono-num" />
                        <input type="number" step={5} value={esMins} onChange={(e) => setEsMins(e.target.value)} className="w-20 px-2.5 py-1.5 border border-[#D8D7D2] rounded font-mono-num" />
                        <button type="button" onClick={() => saveEditService(s.id)} className="px-3 py-1.5 bg-[#121316] text-white rounded cursor-pointer">Guardar</button>
                        <button type="button" onClick={() => setEditingSvcId(null)} className="px-2.5 py-1.5 border border-[#D8D7D2] rounded cursor-pointer">No</button>
                      </div>
                    ) : (
                      <>
                        <div>
                          <p className="font-semibold text-[#121316]">
                            {s.name} <span className="font-normal text-[#525866]">· {s.category} ({s.modality})</span>
                          </p>
                          <p className="font-mono-num text-[#525866]">
                            {s.duration_minutes} min · {formatEur(s.price_cents)} ·{' '}
                            <span className={s.is_active === 0 ? 'text-[#B45309]' : 'text-[#15803D]'}>
                              {s.is_active === 0 ? 'Pausado' : 'Activo'}
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSvcId(s.id);
                              setEsName(s.name);
                              setEsPrice(String(s.price_cents / 100));
                              setEsMins(String(s.duration_minutes));
                            }}
                            className="px-2.5 py-1 border border-[#D8D7D2] rounded cursor-pointer"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiFetch(`/pro/services/${s.id}`, { method: 'DELETE' });
                                notifyOk('Servicio eliminado.');
                                await onReload();
                              } catch (err) {
                                setErrorMsg((err as Error).message);
                              }
                            }}
                            className="p-1.5 border border-red-200 text-[#DC2626] rounded hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- 4. MI PORTFOLIO PORTABLE ----------------
  if (section === 'pro_portfolio') {
    const uploadPortfolioItem = async (e: FormEvent) => {
      e.preventDefault();
      if (!uploadFile || !uploadTitle.trim()) return;
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('title', uploadTitle.trim());
      fd.append('category', uploadCat);
      fd.append('clientConsentConfirmed', 'true');
      try {
        await apiFetch('/portfolio', { method: 'POST', body: fd });
        setUploadTitle('');
        setUploadFile(null);
        notifyOk('Trabajo añadido a tu portfolio personal.');
        await onReload();
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    };

    return (
      <div className="space-y-6">
        <form onSubmit={uploadPortfolioItem} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-4">
          <h2 className="font-display font-semibold text-[#121316]">Subir Fotografía o Vídeo al Portfolio Personal</h2>
          <p className="text-xs text-[#525866]">Tu portfolio es tuyo: se conserva aunque cambies de barbería. Validación MIME real en servidor.</p>
          <div className="grid sm:grid-cols-3 gap-3">
            <input type="text" required value={uploadTitle} onChange={(e) => setUploadTitle(e.target.value)} placeholder="Título del corte o técnica" className="px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg" />
            <select value={uploadCat} onChange={(e) => setUploadCat(e.target.value)} className="px-3 py-2 text-sm border border-[#D8D7D2] rounded-lg">
              <option value="Degradados">Degradados</option>
              <option value="Barba">Barba</option>
              <option value="Corte Moderno">Corte Moderno</option>
              <option value="Corte Clásico">Corte Clásico</option>
              <option value="A Domicilio">A Domicilio</option>
            </select>
            <input type="file" required accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={(e) => setUploadFile(e.target.files?.[0] || null)} className="text-xs py-1.5" />
          </div>
          <button type="submit" className="px-5 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg cursor-pointer">Publicar en Portfolio</button>
        </form>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {proData.portfolio.map((item) => (
            <div key={item.id} className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
              <div className="aspect-[4/3] bg-[#F3F2EF]">
                {item.media_type === 'video' ? (
                  <video src={safeImageUrl(item.media_url)} controls className="w-full h-full object-cover" />
                ) : (
                  <img src={safeImageUrl(item.media_url)} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                )}
              </div>
              <div className="p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#121316] truncate">{item.title}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/portfolio/${item.id}`, { method: 'DELETE' });
                        notifyOk('Elemento eliminado del portfolio.');
                        await onReload();
                      } catch (err) {
                        setErrorMsg((err as Error).message);
                      }
                    }}
                    className="text-[#DC2626] cursor-pointer shrink-0"
                  >
                    Eliminar
                  </button>
                </div>
                <p className="text-[11px] text-[#525866] font-mono-num">
                  {item.category} · {item.views_count} vistas · {item.likes_count} me gusta
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ---------------- 5. MIS RESEÑAS Y REPUTACIÓN ----------------
  let badges: string[] = [];
  try {
    badges = JSON.parse(String(proData.pro.badges_json || '[]')) as string[];
  } catch {
    badges = [];
  }

  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
          <p className="text-xs text-[#525866]">Puntuación media</p>
          <p className="font-mono-num text-2xl font-bold text-[#9A6B2F] mt-1">
            {Number(proData.pro.rating_avg || 0).toFixed(2)} ★
          </p>
        </div>
        <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
          <p className="text-xs text-[#525866]">Reseñas verificadas</p>
          <p className="font-mono-num text-2xl font-bold text-[#121316] mt-1">{proData.reviews.length}</p>
        </div>
        <div className="p-4 bg-white border border-[#E6E5E1] rounded-xl">
          <p className="text-xs text-[#525866]">Insignias obtenidas</p>
          <p className="text-xs font-medium text-[#121316] mt-1.5">
            {badges.length > 0 ? badges.join(' · ') : 'Profesional MYBARBER'}
          </p>
        </div>
      </div>

      <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6E5E1]">
          <h2 className="font-display font-semibold text-[#121316] flex items-center gap-2">
            <Award className="w-4 h-4 text-[#9A6B2F]" /> Valoraciones de Tus Clientes
          </h2>
        </div>
        {proData.reviews.length === 0 ? (
          <p className="p-6 text-xs text-[#525866] text-center">Aún no tienes valoraciones registradas.</p>
        ) : (
          <div className="divide-y divide-[#F0EFEA]">
            {proData.reviews.map((rv) => (
              <div key={rv.id} className="p-4 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#121316]">{rv.client_name}</span>
                  <span className="font-mono-num font-bold text-[#9A6B2F]">{rv.overall_rating}.0 ★</span>
                </div>
                <p className="text-[#525866] leading-relaxed">{rv.comment}</p>
                <p className="text-[11px] font-mono-num text-[#6B7280]">
                  Calidad {rv.quality_rating}/5 · Puntualidad {rv.punctuality_rating}/5 · Higiene {rv.hygiene_rating}/5 ·{' '}
                  {new Date(rv.created_at).toLocaleDateString(intlLocale)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
