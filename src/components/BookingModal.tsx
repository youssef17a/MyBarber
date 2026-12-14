import { useEffect, useState } from 'react';
import { X, CheckCircle2, MapPin, Clock, AlertCircle, Banknote, CreditCard, Smartphone, ShieldCheck, LocateFixed } from 'lucide-react';
import { AuthUser, LegalDocType, PaymentMethodCode, ServiceItem } from '../types';
import { apiFetch, formatEur, toLocalDateStr } from '../lib/api';
import { useI18n } from '../lib/i18n';

export interface BookingTarget {
  barbershopId: string | null;
  barbershopName: string | null;
  branchId: string | null;
  branchName: string | null;
  professionalId: string;
  professionalName: string;
  supportsShop: boolean;
  supportsHome: boolean;
  acceptedPaymentMethods?: PaymentMethodCode[];
  services: ServiceItem[];
  preselectedServiceId?: string;
}

interface BookingModalProps {
  target: BookingTarget | null;
  user: AuthUser | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onOpenLegal?: (doc: LegalDocType) => void;
  onBooked: (code: string) => void;
}

interface SlotOption {
  startIso: string;
  endIso: string;
  label: string;
  seatId: string | null;
  seatName: string | null;
  isImmediateWindow: boolean;
}

export function BookingModal({ target, user, onClose, onRequireAuth, onOpenLegal, onBooked }: BookingModalProps) {
  const { t } = useI18n();
  const [modality, setModality] = useState<'shop' | 'home'>('shop');
  const [serviceId, setServiceId] = useState('');
  const [dateStr, setDateStr] = useState(() => toLocalDateStr());
  const [homeAddress, setHomeAddress] = useState('');
  const [homeQuote, setHomeQuote] = useState<{
    covered: boolean;
    distanceKm: number;
    maxRadiusKm: number;
    estimatedTravelMinutes: number;
    travelFeeCents: number;
    reason?: string;
  } | null>(null);
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<SlotOption | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>('cash');
  const [couponCode, setCouponCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ couponCode: string; title: string; discountPercent: number } | null>(null);
  const [promoMsg, setPromoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [clientNotes, setClientNotes] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [waitlistMsg, setWaitlistMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmedCode, setConfirmedCode] = useState<string | null>(null);

  const allowedPaymentMethods: PaymentMethodCode[] =
    target?.acceptedPaymentMethods && target.acceptedPaymentMethods.length > 0
      ? target.acceptedPaymentMethods
      : ['cash', 'card', 'bizum'];

  useEffect(() => {
    if (!target) return;
    const initialMod = target.supportsShop ? 'shop' : 'home';
    setModality(initialMod);
    const methods =
      target.acceptedPaymentMethods && target.acceptedPaymentMethods.length > 0
        ? target.acceptedPaymentMethods
        : (['cash', 'card', 'bizum'] as PaymentMethodCode[]);
    setPaymentMethod(methods[0] || 'cash');
    setServiceId(target.preselectedServiceId || target.services[0]?.id || '');
    setSelectedSlot(null);
    setHomeQuote(null);
    setCouponCode('');
    setAppliedPromo(null);
    setPromoMsg(null);
    setWaitlistMsg('');
    setError('');
    setConfirmedCode(null);
  }, [target]);

  useEffect(() => {
    if (!target || !serviceId) return;
    if (modality === 'home' && !homeQuote?.covered) {
      setSlots([]);
      return;
    }
    setLoadingSlots(true);
    setSelectedSlot(null);
    const params = new URLSearchParams({
      professionalId: target.professionalId,
      serviceId,
      date: dateStr,
      modality,
      travelMinutes: String(homeQuote?.estimatedTravelMinutes || 0),
    });
    if (target.branchId && modality === 'shop') {
      params.set('branchId', target.branchId);
    }
    apiFetch<{ slots: SlotOption[] }>(`/availability/slots?${params.toString()}`)
      .then((res) => setSlots(res.slots))
      .catch(() => setSlots([]))
      .finally(() => setLoadingSlots(false));
  }, [target, serviceId, dateStr, modality, homeQuote]);

  if (!target) return null;

  const selectedService = target.services.find((s) => s.id === serviceId) || target.services[0];
  const travelFee = modality === 'home' && homeQuote?.covered ? homeQuote.travelFeeCents : 0;
  const subtotalCents = (selectedService?.price_cents || 0) + travelFee;
  const discountCents = appliedPromo ? Math.round((subtotalCents * appliedPromo.discountPercent) / 100) : 0;
  const totalCents = Math.max(0, subtotalCents - discountCents);

  const validatePromo = async () => {
    const code = couponCode.trim();
    if (!code) {
      setAppliedPromo(null);
      setPromoMsg(null);
      return;
    }
    setValidatingPromo(true);
    setPromoMsg(null);
    try {
      const qs = new URLSearchParams({ code, professionalId: target.professionalId });
      if (modality === 'shop' && target.barbershopId) qs.set('barbershopId', target.barbershopId);
      const res = await apiFetch<{ valid: boolean; couponCode: string; title: string; discountPercent: number }>(
        `/promotions/validate?${qs.toString()}`
      );
      setAppliedPromo({ couponCode: res.couponCode, title: res.title, discountPercent: res.discountPercent });
      setPromoMsg({ ok: true, text: `Aplicado: ${res.title} (-${res.discountPercent}%)` });
    } catch (err) {
      setAppliedPromo(null);
      setPromoMsg({ ok: false, text: (err as Error).message });
    } finally {
      setValidatingPromo(false);
    }
  };

  const checkCoverage = async () => {
    if (!homeAddress.trim()) return;
    setError('');
    try {
      const q = await apiFetch<NonNullable<typeof homeQuote>>('/availability/home-quote', {
        method: 'POST',
        body: JSON.stringify({ professionalId: target.professionalId, address: homeAddress }),
      });
      setHomeQuote(q);
      if (!q.covered) setError(q.reason || 'Fuera de zona de cobertura.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const checkCoverageWithGps = () => {
    if (!navigator.geolocation) {
      setError('Tu navegador no admite geolocalización GPS.');
      return;
    }
    setError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const addrLabel = homeAddress.trim() || `Ubicación GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        if (!homeAddress.trim()) setHomeAddress(addrLabel);
        try {
          const q = await apiFetch<NonNullable<typeof homeQuote>>('/availability/home-quote', {
            method: 'POST',
            body: JSON.stringify({ professionalId: target.professionalId, address: addrLabel, lat, lng }),
          });
          setHomeQuote(q);
          if (!q.covered) setError(q.reason || 'Tu ubicación supera el radio de cobertura.');
        } catch (err) {
          setError((err as Error).message);
        }
      },
      () => setError('No se pudo obtener tu GPS. Introduce la dirección manualmente.'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleConfirm = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!selectedSlot || !selectedService) {
      setError('Selecciona una hora disponible.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ booking: { bookingCode: string } }>('/bookings', {
        method: 'POST',
        body: JSON.stringify({
          barbershopId: modality === 'shop' ? target.barbershopId : null,
          branchId: modality === 'shop' ? target.branchId : null,
          professionalId: target.professionalId,
          serviceId: selectedService.id,
          modality,
          startIso: selectedSlot.startIso,
          homeAddress: modality === 'home' ? homeAddress : undefined,
          paymentMode: 'in_shop',
          paymentMethod,
          couponCode: couponCode.trim() || undefined,
          clientNotes: clientNotes.trim() || undefined,
        }),
      });
      setConfirmedCode(res.booking.bookingCode);
      onBooked(res.booking.bookingCode);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleWaitlist = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>('/waitlist', {
        method: 'POST',
        body: JSON.stringify({
          barbershopId: target.barbershopId,
          professionalId: target.professionalId,
          serviceId,
          targetDate: dateStr,
        }),
      });
      setWaitlistMsg(res.message);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-[#E6E5E1] rounded-xl w-full max-w-2xl shadow-xl my-8 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E6E5E1]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#121316]">{t('book.title', { name: target.professionalName })}</h2>
            <p className="text-xs text-[#525866]">
              {target.barbershopName ? `${target.barbershopName}${target.branchName ? ` · ${target.branchName}` : ''}` : t('book.independent')}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-[#525866] hover:text-[#121316] rounded-lg" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {confirmedCode ? (
          <div className="p-8 text-center space-y-4">
            <CheckCircle2 className="w-12 h-12 text-[#15803D] mx-auto" />
            <h3 className="font-display text-2xl font-bold text-[#121316]">{t('book.confirmedTitle')}</h3>
            <p className="text-sm text-[#525866]">
              {t('book.confirmedCode', { code: confirmedCode })}
              {selectedSlot?.seatName ? ` ${t('book.assignedSeat', { seat: selectedSlot.seatName })}` : ''}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
            >
              {t('book.backApp')}
            </button>
          </div>
        ) : (
          <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
            {/* Modality */}
            {target.supportsShop && target.supportsHome && (
              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1.5">{t('book.modality')}</label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-[#F3F2EF] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setModality('shop')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors ${
                      modality === 'shop' ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866]'
                    }`}
                  >
                    {t('book.inShop')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModality('home')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors ${
                      modality === 'home' ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866]'
                    }`}
                  >
                    {t('book.atHome')}
                  </button>
                </div>
              </div>
            )}

            {/* Home address coverage checker */}
            {modality === 'home' && (
              <div className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg space-y-2.5">
                <label className="block text-xs font-medium text-[#121316]">{t('book.homeAddrLabel')}</label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={homeAddress}
                    onChange={(e) => setHomeAddress(e.target.value)}
                    placeholder="Calle de Alcalá 120, Madrid"
                    className="flex-1 min-w-[180px] px-3 py-2 text-sm bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                  />
                  <button
                    type="button"
                    onClick={checkCoverageWithGps}
                    title="Calcular con mi GPS actual"
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-white border border-[#D8D7D2] text-[#121316] rounded-lg hover:border-[#121316] whitespace-nowrap cursor-pointer"
                  >
                    <LocateFixed className="w-3.5 h-3.5" /> GPS
                  </button>
                  <button
                    type="button"
                    onClick={checkCoverage}
                    className="px-4 py-2 text-xs font-medium bg-[#121316] text-white rounded-lg hover:bg-[#272A30] whitespace-nowrap cursor-pointer"
                  >
                    {t('book.verifyZone')}
                  </button>
                </div>
                {homeQuote?.covered && (
                  <div className="flex items-center gap-4 text-xs text-[#15803D] font-medium">
                    <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {homeQuote.distanceKm} km / {homeQuote.maxRadiusKm} km</span>
                    <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> ~{homeQuote.estimatedTravelMinutes} min</span>
                    <span className="font-mono-num">+{formatEur(homeQuote.travelFeeCents)}</span>
                  </div>
                )}
              </div>
            )}

            {/* Service & Date */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('book.service')}</label>
                <select
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                >
                  {target.services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.duration_minutes} min · {formatEur(s.price_cents)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('book.date')}</label>
                <input
                  type="date"
                  min={toLocalDateStr()}
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                />
              </div>
            </div>

            {/* Real-time Slots */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium text-[#525866]">{t('book.slotsLabel')}</label>
                {selectedSlot?.seatName && (
                  <span className="text-xs text-[#525866] font-mono-num">{t('book.seat')} {selectedSlot.seatName}</span>
                )}
              </div>

              {modality === 'home' && !homeQuote?.covered ? (
                <p className="text-xs text-[#525866] py-3 border border-dashed border-[#D8D7D2] rounded-lg text-center">
                  {t('book.verifyFirst')}
                </p>
              ) : loadingSlots ? (
                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="h-9 bg-[#F3F2EF] animate-pulse rounded-lg" />
                  ))}
                </div>
              ) : slots.length === 0 ? (
                <div className="p-4 border border-[#E6E5E1] rounded-lg text-center space-y-2">
                  <p className="text-xs text-[#525866]">{t('book.noSlots')}</p>
                  <button
                    type="button"
                    onClick={handleWaitlist}
                    className="px-4 py-1.5 text-xs font-medium border border-[#121316] text-[#121316] rounded-lg hover:bg-[#121316] hover:text-white transition-colors cursor-pointer"
                  >
                    {t('book.waitlistBtn')}
                  </button>
                  {waitlistMsg && <p className="text-xs text-[#15803D]">{waitlistMsg}</p>}
                </div>
              ) : (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {slots.map((slot) => {
                    const active = selectedSlot?.startIso === slot.startIso;
                    return (
                      <button
                        key={slot.startIso}
                        type="button"
                        onClick={() => setSelectedSlot(slot)}
                        className={`py-2 px-2 text-xs font-mono-num font-medium rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#121316] text-white border-[#121316]'
                            : 'bg-white text-[#121316] border-[#D8D7D2] hover:border-[#121316]'
                        }`}
                      >
                        {slot.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Payment & Coupon */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1.5">{t('book.paymentMode')}</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {allowedPaymentMethods.map((method) => {
                    const active = paymentMethod === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setPaymentMethod(method)}
                        className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#121316] text-white border-[#121316]'
                            : 'bg-white text-[#525866] border-[#D8D7D2] hover:border-[#121316]'
                        }`}
                      >
                        {method === 'cash' && <Banknote className="w-3.5 h-3.5 shrink-0" />}
                        {method === 'card' && <CreditCard className="w-3.5 h-3.5 shrink-0" />}
                        {method === 'bizum' && <Smartphone className="w-3.5 h-3.5 shrink-0" />}
                        <span>{t(`pay.${method}`)}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#525866] mt-1.5">{t('pay.inPersonNote')}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1">{t('book.promoLabel')}</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => {
                      setCouponCode(e.target.value.toUpperCase());
                      if (appliedPromo) setAppliedPromo(null);
                      if (promoMsg) setPromoMsg(null);
                    }}
                    placeholder="CHAMBERI15"
                    className="flex-1 px-3 py-2 text-sm font-mono-num bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                  />
                  <button
                    type="button"
                    disabled={validatingPromo || !couponCode.trim()}
                    onClick={validatePromo}
                    className="px-3 py-2 text-xs font-medium border border-[#121316] text-[#121316] rounded-lg hover:bg-[#121316] hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    {validatingPromo ? '...' : t('book.apply')}
                  </button>
                </div>
                {promoMsg && (
                  <p className={`text-[11px] mt-1 font-medium ${promoMsg.ok ? 'text-[#15803D]' : 'text-[#DC2626]'}`}>
                    {promoMsg.text}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#525866] mb-1">{t('book.notesLabel')}</label>
              <input
                type="text"
                value={clientNotes}
                onChange={(e) => setClientNotes(e.target.value)}
                placeholder="..."
                className="w-full px-3 py-2 text-sm bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 text-xs text-[#DC2626] font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="p-2.5 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg text-[11px] text-[#525866] flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#9A6B2F] shrink-0 mt-0.5" />
              <span>
                {t('book.gdprNotice')}{' '}
                <button
                  type="button"
                  onClick={() => onOpenLegal?.('privacy')}
                  className="underline font-medium text-[#121316] cursor-pointer"
                >
                  {t('book.gdprLink')}
                </button>
                .
              </span>
            </div>

            <div className="pt-3 border-t border-[#E6E5E1] flex items-center justify-between gap-4">
              <div>
                <span className="text-xs text-[#525866] block">
                  {appliedPromo ? t('book.totalDiscounted', { pct: appliedPromo.discountPercent }) : t('book.totalEstimated')}
                </span>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono-num text-xl font-bold text-[#121316]">{formatEur(totalCents)}</span>
                  {discountCents > 0 && (
                    <span className="font-mono-num text-xs text-[#525866] line-through">{formatEur(subtotalCents)}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={submitting || (Boolean(user) && !selectedSlot)}
                onClick={handleConfirm}
                className="px-6 py-2.5 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {submitting ? t('book.confirming') : user ? t('book.confirmBtn') : t('book.loginToConfirm')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
