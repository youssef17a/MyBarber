import { useEffect, useState } from 'react';
import { ArrowLeft, MapPin, Phone, Mail, Star, Clock, Armchair, MessageSquare, MessageCircle, Navigation } from 'lucide-react';
import { apiFetch, formatEur, formatTelHref, formatWhatsAppUrl, safeImageUrl } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { ChatLaunchTarget, PaymentMethodCode, PortfolioItem, ReviewItem, ServiceItem } from '../types';
import { AppRoute } from './Navbar';
import { BookingTarget } from './BookingModal';
import { InteractiveMap } from './InteractiveMap';
import { applyClientSeo } from '../lib/seo';

interface ShopDetailViewProps {
  slug: string;
  onNavigate: (r: AppRoute) => void;
  onBook: (target: BookingTarget) => void;
  onStartChat?: (target: ChatLaunchTarget) => void;
}

interface ShopDetailPayload {
  shop: {
    id: string;
    slug: string;
    name: string;
    description: string;
    cover_url: string | null;
    phone: string;
    email: string;
    instagram: string | null;
    rating_avg: number;
    rating_count: number;
    accepted_payment_methods?: PaymentMethodCode[];
  };
  branches: Array<{
    id: string;
    name: string;
    address_line: string;
    city: string;
    postal_code: string;
    latitude: number;
    longitude: number;
    phone?: string | null;
    opening_hours_json: string;
  }>;
  seats: Array<{ id: string; branch_id: string; code: string; name: string }>;
  services: ServiceItem[];
  team: Array<{
    id: string;
    slug: string;
    display_name: string;
    phone?: string | null;
    avatar_url: string | null;
    role_title: string;
    branch_id: string;
    rating_avg: number;
    home_service_enabled: number;
  }>;
  gallery: PortfolioItem[];
  reviews: ReviewItem[];
}

export function ShopDetailView({ slug, onNavigate, onBook, onStartChat }: ShopDetailViewProps) {
  const { t } = useI18n();
  const [data, setData] = useState<ShopDetailPayload | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiFetch<ShopDetailPayload>(`/barbershops/${slug}`)
      .then((res) => {
        setData(res);
        setSelectedBranchId(res.branches[0]?.id || '');
        const primary = res.branches[0];
        const city = primary?.city || 'España';
        applyClientSeo({
          title: `${res.shop.name} – Barbería en ${city} | MYBARBER`.slice(0, 65),
          description: `${res.shop.description.slice(0, 120)} Reserva cita online en ${res.shop.name} (${city}).`.slice(0, 160),
          path: `/barberia/${res.shop.slug}`,
          image: res.shop.cover_url,
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'BarberShop',
            name: res.shop.name,
            description: res.shop.description,
            url: `${window.location.origin}/barberia/${res.shop.slug}`,
            telephone: res.shop.phone || undefined,
            priceRange: '€€',
            address: primary
              ? {
                  '@type': 'PostalAddress',
                  streetAddress: primary.address_line,
                  addressLocality: primary.city,
                  postalCode: primary.postal_code,
                  addressCountry: 'ES',
                }
              : undefined,
            aggregateRating:
              res.shop.rating_count > 0
                ? {
                    '@type': 'AggregateRating',
                    ratingValue: Number(res.shop.rating_avg.toFixed(2)),
                    reviewCount: res.shop.rating_count,
                  }
                : undefined,
          },
        });
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) {
    return <div className="max-w-[1280px] mx-auto px-6 py-12"><div className="h-64 bg-white rounded-xl animate-pulse" /></div>;
  }
  if (error || !data) {
    return (
      <div className="max-w-[1280px] mx-auto px-6 py-16 text-center space-y-4">
        <p className="text-sm text-[#DC2626]">{error || 'Barbería no disponible'}</p>
        <button type="button" onClick={() => onNavigate({ view: 'explore' })} className="px-4 py-2 bg-[#121316] text-white text-xs rounded-lg">
          Volver al buscador
        </button>
      </div>
    );
  }

  const { shop, branches, seats, services, team, gallery, reviews } = data;
  const activeBranch = branches.find((b) => b.id === selectedBranchId) || branches[0];
  const branchSeats = seats.filter((s) => s.branch_id === activeBranch?.id);
  const defaultPro = team[0];

  const triggerBooking = (svcId?: string, pro?: typeof defaultPro) => {
    const targetPro = pro || defaultPro;
    if (!targetPro) return;
    onBook({
      barbershopId: shop.id,
      barbershopName: shop.name,
      branchId: activeBranch?.id || null,
      branchName: activeBranch?.name || null,
      professionalId: targetPro.id,
      professionalName: targetPro.display_name,
      supportsShop: true,
      supportsHome: Boolean(targetPro.home_service_enabled),
      acceptedPaymentMethods: shop.accepted_payment_methods,
      services,
      preselectedServiceId: svcId,
    });
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 space-y-10 pb-20">
      <button
        type="button"
        onClick={() => onNavigate({ view: 'explore' })}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525866] hover:text-[#121316] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" /> {t('shop.backMarket')}
      </button>

      {/* Shop Header */}
      <div className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-5 aspect-[16/10] lg:aspect-auto bg-[#1C1E22]">
          {safeImageUrl(shop.cover_url) && (
            <img src={safeImageUrl(shop.cover_url)} alt={shop.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          )}
        </div>
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="font-display text-3xl font-bold text-[#121316]">{shop.name}</h1>
              <span className="inline-flex items-center gap-1 text-sm font-mono-num font-semibold text-[#121316]">
                <Star className="w-4 h-4 fill-[#9A6B2F] text-[#9A6B2F]" />
                {shop.rating_avg.toFixed(1)} ({shop.rating_count} reseñas)
              </span>
            </div>
            <p className="text-sm text-[#525866] leading-relaxed">{shop.description}</p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#525866] pt-1">
              <span className="inline-flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> {activeBranch?.phone || shop.phone}</span>
              <span className="inline-flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" /> {shop.email}</span>
              {shop.instagram && <span>{shop.instagram}</span>}
              <div className="flex flex-wrap items-center gap-2 w-full pt-1">
                {formatWhatsAppUrl(activeBranch?.phone || shop.phone, `Hola ${shop.name}, os escribo desde mybarber.es para consultar una cita.`) && (
                  <a
                    href={formatWhatsAppUrl(activeBranch?.phone || shop.phone, `Hola ${shop.name}, os escribo desde mybarber.es para consultar una cita.`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#15803D] text-white rounded-lg font-medium hover:bg-[#166534] transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                )}
                {formatTelHref(activeBranch?.phone || shop.phone) && (
                  <a
                    href={formatTelHref(activeBranch?.phone || shop.phone)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D8D7D2] text-[#121316] rounded-lg font-medium hover:border-[#121316] transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" /> Llamar al móvil
                  </a>
                )}
                {onStartChat && (
                  <button
                    type="button"
                    onClick={() => onStartChat({ barbershopId: shop.id, contextType: 'shop', contextLabel: shop.name })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#121316] text-[#121316] rounded-lg font-medium hover:bg-[#121316] hover:text-white transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> {t('shop.chatShop')}
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-[#525866]">
              <span className="font-medium text-[#121316]">{t('pay.acceptedMethods')}:</span>
              {(shop.accepted_payment_methods && shop.accepted_payment_methods.length > 0
                ? shop.accepted_payment_methods
                : (['cash', 'card', 'bizum'] as PaymentMethodCode[])
              ).map((m) => (
                <span key={m} className="px-2 py-0.5 bg-[#F8F8F7] border border-[#E6E5E1] rounded font-medium text-[#121316]">
                  {t(`pay.${m}`)}
                </span>
              ))}
            </div>
          </div>

          {/* Branch Selector */}
          <div className="space-y-2 pt-4 border-t border-[#E6E5E1]">
            <p className="text-xs font-medium text-[#525866]">{t('shop.branchSelected')}</p>
            <div className="flex flex-wrap gap-2">
              {branches.map((br) => (
                <button
                  key={br.id}
                  type="button"
                  onClick={() => setSelectedBranchId(br.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                    br.id === activeBranch?.id
                      ? 'bg-[#121316] text-white border-[#121316]'
                      : 'bg-white text-[#525866] border-[#E6E5E1]'
                  }`}
                >
                  {br.name}
                </button>
              ))}
            </div>
            {activeBranch && (() => {
              let hoursText = 'L–V 09:30–20:30 · Sáb 10:00–19:00';
              try {
                const oh = JSON.parse(activeBranch.opening_hours_json || '{}') as Record<string, string>;
                const labels: Array<[string, string]> = [
                  ['mon', 'Lun'],
                  ['tue', 'Mar'],
                  ['wed', 'Mié'],
                  ['thu', 'Jue'],
                  ['fri', 'Vie'],
                  ['sat', 'Sáb'],
                  ['sun', 'Dom'],
                ];
                const parts = labels
                  .map(([k, lbl]) => {
                    const val = oh[k];
                    if (!val || val === 'closed') return null;
                    return `${lbl} ${val}`;
                  })
                  .filter(Boolean);
                if (parts.length > 0) {
                  // Compact consecutive identical weekday hours when mon-fri match
                  const monVal = oh.mon;
                  if (monVal && monVal !== 'closed' && oh.tue === monVal && oh.wed === monVal && oh.thu === monVal && oh.fri === monVal) {
                    const extra = [
                      oh.sat && oh.sat !== 'closed' ? `Sáb ${oh.sat}` : null,
                      oh.sun && oh.sun !== 'closed' ? `Dom ${oh.sun}` : null,
                    ].filter(Boolean);
                    hoursText = [`L–V ${monVal}`, ...extra].join(' · ');
                  } else {
                    hoursText = parts.join(' · ');
                  }
                }
              } catch {
                // keep default fallback
              }
              return (
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#525866] pt-1">
                  <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {activeBranch.address_line}, {activeBranch.city} ({activeBranch.postal_code})</span>
                  <span className="inline-flex items-center gap-1"><Armchair className="w-3.5 h-3.5" /> {t('shop.activeSeats', { count: branchSeats.length })}</span>
                  <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {hoursText}</span>
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Interactive Branch Location Map */}
      {activeBranch && Number.isFinite(activeBranch.latitude) && Number.isFinite(activeBranch.longitude) && (
        <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#121316]">
                Ubicación · {activeBranch.name}
              </h2>
              <p className="text-xs text-[#525866]">
                {activeBranch.address_line}, {activeBranch.postal_code} {activeBranch.city}
              </p>
            </div>
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${activeBranch.latitude},${activeBranch.longitude}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30]"
            >
              <Navigation className="w-3.5 h-3.5" /> Cómo llegar en Google Maps
            </a>
          </div>
          <InteractiveMap
            markers={branches.map((br) => ({
              id: br.id,
              kind: 'branch' as const,
              title: `${shop.name} · ${br.name}`,
              subtitle: `${br.address_line}, ${br.city}`,
              city: br.city,
              lat: Number(br.latitude),
              lng: Number(br.longitude),
              ratingAvg: shop.rating_avg,
              ratingCount: shop.rating_count,
              phone: br.phone || shop.phone,
            }))}
            selectedId={activeBranch.id}
            onSelectMarker={(m) => setSelectedBranchId(m.id)}
            heightClassName="h-[280px] sm:h-[320px]"
            defaultZoom={15}
          />
        </div>
      )}

      {/* Services & Team Grid */}
      <div className="grid lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-4">
          <h2 className="font-display text-xl font-bold text-[#121316]">{t('shop.servicesTitle')}</h2>
          <div className="bg-white border border-[#E6E5E1] rounded-xl divide-y divide-[#F0EFEA]">
            {services.map((svc) => (
              <div key={svc.id} className="p-4 sm:p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-sm text-[#121316]">{svc.name}</p>
                  <p className="text-xs text-[#525866] mt-0.5">
                    {svc.category} · {svc.duration_minutes} min{svc.description ? ` · ${svc.description}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="font-mono-num text-sm font-semibold text-[#121316]">{formatEur(svc.price_cents)}</span>
                  <button
                    type="button"
                    onClick={() => triggerBooking(svc.id)}
                    className="px-3.5 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
                  >
                    {t('mkt.book')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <h2 className="font-display text-xl font-bold text-[#121316]">{t('shop.teamTitle')}</h2>
          <div className="space-y-3">
            {team.map((member) => (
              <div key={member.id} className="p-4 bg-white border border-[#E6E5E1] rounded-xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-lg overflow-hidden bg-[#F3F2EF] shrink-0">
                    {safeImageUrl(member.avatar_url) && (
                      <img src={safeImageUrl(member.avatar_url)} alt={member.display_name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    )}
                  </div>
                  <div>
                    <p className="font-medium text-sm text-[#121316]">{member.display_name}</p>
                    <p className="text-xs text-[#525866]">{member.role_title} · {member.rating_avg.toFixed(1)} ★</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {formatWhatsAppUrl(member.phone || activeBranch?.phone || shop.phone, `Hola ${member.display_name}, te escribo desde mybarber.es para reservar cita contigo.`) && (
                    <a
                      href={formatWhatsAppUrl(member.phone || activeBranch?.phone || shop.phone, `Hola ${member.display_name}, te escribo desde mybarber.es para reservar cita contigo.`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`WhatsApp a ${member.display_name}`}
                      className="p-1.5 border border-[#15803D]/35 bg-[#15803D]/10 text-[#15803D] rounded-lg hover:bg-[#15803D] hover:text-white transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {formatTelHref(member.phone || activeBranch?.phone || shop.phone) && (
                    <a
                      href={formatTelHref(member.phone || activeBranch?.phone || shop.phone)}
                      title={`Llamar a ${member.display_name}`}
                      className="p-1.5 border border-[#D8D7D2] text-[#121316] rounded-lg hover:border-[#121316]"
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {onStartChat && (
                    <button
                      type="button"
                      onClick={() =>
                        onStartChat({
                          professionalId: member.id,
                          barbershopId: shop.id,
                          contextType: 'pro',
                          contextLabel: member.display_name,
                        })
                      }
                      className="p-1.5 border border-[#D8D7D2] text-[#121316] rounded-lg hover:bg-[#F8F8F7] cursor-pointer"
                      title={`Chatear con ${member.display_name}`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'pro', slug: member.slug })}
                    className="text-xs font-medium text-[#525866] hover:text-[#121316] cursor-pointer px-1"
                  >
                    {t('shop.profile')}
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerBooking(undefined, member)}
                    className="px-3 py-1.5 border border-[#121316] text-[#121316] text-xs font-medium rounded-lg hover:bg-[#121316] hover:text-white transition-colors cursor-pointer"
                  >
                    {t('shop.appt')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Gallery & Reviews */}
      {gallery.length > 0 && (
        <div className="space-y-4">
          <h2 className="font-display text-xl font-bold text-[#121316]">{t('shop.galleryTitle')}</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {gallery.map((item) => (
              <div key={item.id} className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
                <div className="aspect-[4/3] bg-[#F3F2EF]">
                  {safeImageUrl(item.media_url) && (
                    <img src={safeImageUrl(item.media_url)} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="p-4">
                  <p className="font-medium text-sm text-[#121316]">{item.title}</p>
                  <p className="text-xs text-[#525866] mt-0.5">{item.category} · {item.professional_name}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {reviews.length > 0 && (
        <div className="space-y-4">
          <h2 className="font-display text-xl font-bold text-[#121316]">{t('shop.reviewsTitle')}</h2>
          <div className="grid md:grid-cols-2 gap-4">
            {reviews.map((rev) => (
              <div key={rev.id} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#121316]">{rev.client_name}</span>
                  <span className="font-mono-num text-[#9A6B2F] font-semibold">{rev.overall_rating}.0 ★</span>
                </div>
                <p className="text-sm text-[#525866]">{rev.comment}</p>
                <p className="text-xs text-[#7B818F] font-mono-num">
                  Calidad {rev.quality_rating}/5 · Puntualidad {rev.punctuality_rating}/5 · Higiene {rev.hygiene_rating}/5
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
