import { useEffect, useState } from 'react';
import { ArrowLeft, Star, MapPin, ShieldCheck, Globe, MessageSquare, MessageCircle, Phone, Navigation } from 'lucide-react';
import { apiFetch, formatEur, formatTelHref, formatWhatsAppUrl, safeImageUrl } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { ChatLaunchTarget, PaymentMethodCode, PortfolioItem, ReviewItem, ServiceItem } from '../types';
import { AppRoute } from './Navbar';
import { BookingTarget } from './BookingModal';
import { InteractiveMap } from './InteractiveMap';
import { applyClientSeo } from '../lib/seo';

interface ProDetailViewProps {
  slug: string;
  onNavigate: (r: AppRoute) => void;
  onBook: (target: BookingTarget) => void;
  onStartChat?: (target: ChatLaunchTarget) => void;
}

interface ProDetailPayload {
  pro: {
    id: string;
    slug: string;
    display_name: string;
    phone?: string | null;
    avatar_url: string | null;
    bio: string;
    years_experience: number;
    specialties_json: string;
    languages_json: string;
    work_mode: string;
    is_verified: number;
    home_service_enabled: number;
    home_base_city: string;
    home_base_lat: number;
    home_base_lng: number;
    max_radius_km: number;
    travel_fee_cents: number;
    coverage_zones_json: string;
    rating_avg: number;
    rating_count: number;
    completed_services_count: number;
    badges_json: string;
    accepted_payment_methods?: PaymentMethodCode[];
  };
  affiliations: Array<{
    barbershop_id: string;
    slug: string;
    name: string;
    branch_id: string;
    branch_name: string;
    city: string;
    address_line: string;
    latitude?: number;
    longitude?: number;
    role_title: string;
  }>;
  services: ServiceItem[];
  portfolio: PortfolioItem[];
  reviews: ReviewItem[];
}

export function ProDetailView({ slug, onNavigate, onBook, onStartChat }: ProDetailViewProps) {
  const { t } = useI18n();
  const [data, setData] = useState<ProDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    apiFetch<ProDetailPayload>(`/professionals/${slug}`)
      .then((res) => {
        setData(res);
        const city = res.pro.home_base_city || 'España';
        applyClientSeo({
          title: `${res.pro.display_name} – Barbero en ${city} | MYBARBER`.slice(0, 65),
          description: `${res.pro.bio.slice(0, 120)} Reserva cita online con ${res.pro.display_name} en ${city}.`.slice(0, 160),
          path: `/profesional/${res.pro.slug}`,
          ogType: 'profile',
          image: res.pro.avatar_url,
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'HealthAndBeautyBusiness',
            name: `${res.pro.display_name} · Barbero`,
            description: res.pro.bio,
            url: `${window.location.origin}/profesional/${res.pro.slug}`,
            areaServed: city,
            aggregateRating:
              res.pro.rating_count > 0
                ? {
                    '@type': 'AggregateRating',
                    ratingValue: Number(res.pro.rating_avg.toFixed(2)),
                    reviewCount: res.pro.rating_count,
                  }
                : undefined,
          },
        });
      })
      .catch((err) => setError((err as Error).message || 'Profesional no disponible'))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) {
    return <div className="max-w-[1280px] mx-auto px-6 py-12"><div className="h-64 bg-white rounded-xl animate-pulse" /></div>;
  }

  if (error || !data) {
    return (
      <div className="max-w-[1280px] mx-auto px-6 py-16 text-center space-y-4">
        <p className="text-sm text-[#DC2626]">{error || 'Profesional no disponible'}</p>
        <button
          type="button"
          onClick={() => onNavigate({ view: 'explore' })}
          className="px-4 py-2 bg-[#121316] text-white text-xs rounded-lg cursor-pointer"
        >
          Volver al buscador
        </button>
      </div>
    );
  }

  const { pro, affiliations, services, portfolio, reviews } = data;
  const specialties = JSON.parse(pro.specialties_json || '[]') as string[];
  const languages = JSON.parse(pro.languages_json || '[]') as string[];
  const zones = JSON.parse(pro.coverage_zones_json || '[]') as string[];
  const badges = JSON.parse(pro.badges_json || '[]') as string[];
  const primaryShop = affiliations[0];

  const handleBookPro = (svcId?: string) => {
    onBook({
      barbershopId: primaryShop?.barbershop_id || null,
      barbershopName: primaryShop?.name || null,
      branchId: primaryShop?.branch_id || null,
      branchName: primaryShop?.branch_name || null,
      professionalId: pro.id,
      professionalName: pro.display_name,
      supportsShop: pro.work_mode !== 'home',
      supportsHome: Boolean(pro.home_service_enabled),
      acceptedPaymentMethods: pro.accepted_payment_methods,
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
        <ArrowLeft className="w-4 h-4" /> {t('pro.back')}
      </button>

      {/* Independent Portable Profile Card */}
      <div className="bg-white border border-[#E6E5E1] rounded-xl p-6 sm:p-8 flex flex-col md:flex-row gap-8 items-start justify-between">
        <div className="flex flex-col sm:flex-row gap-6 items-start">
          <div className="w-24 h-24 rounded-xl overflow-hidden bg-[#F3F2EF] border border-[#E6E5E1] shrink-0">
            {safeImageUrl(pro.avatar_url) && (
              <img src={safeImageUrl(pro.avatar_url)} alt={pro.display_name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
            )}
          </div>
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-3xl font-bold text-[#121316]">{pro.display_name}</h1>
              {Boolean(pro.is_verified) && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D]">
                  <ShieldCheck className="w-4 h-4" /> {t('pro.verified')}
                </span>
              )}
            </div>
            <p className="text-xs text-[#525866]">
              {t('pro.yearsExp', { years: pro.years_experience })} · {specialties.join(' · ')} · <span className="inline-flex items-center gap-1"><Globe className="w-3 h-3" /> {languages.join(', ')}</span>
            </p>
            <p className="text-sm text-[#525866] max-w-2xl leading-relaxed">{pro.bio}</p>
            {badges.length > 0 && (
              <p className="text-xs text-[#9A6B2F] font-medium pt-1">
                Insignias: {badges.join(' · ')}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-[#525866]">
              <span className="font-medium text-[#121316]">{t('pay.acceptedMethods')}:</span>
              {(pro.accepted_payment_methods && pro.accepted_payment_methods.length > 0
                ? pro.accepted_payment_methods
                : (['cash', 'card', 'bizum'] as PaymentMethodCode[])
              ).map((m) => (
                <span key={m} className="px-2 py-0.5 bg-[#F8F8F7] border border-[#E6E5E1] rounded font-medium text-[#121316]">
                  {t(`pay.${m}`)}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="w-full md:w-auto shrink-0 flex flex-col items-start md:items-end gap-3 pt-4 md:pt-0 border-t md:border-t-0 border-[#E6E5E1]">
          <div className="flex items-center gap-2 font-mono-num">
            <Star className="w-4 h-4 fill-[#9A6B2F] text-[#9A6B2F]" />
            <span className="text-lg font-bold text-[#121316]">{pro.rating_avg.toFixed(1)}</span>
            <span className="text-xs text-[#525866]">({pro.rating_count} reseñas · {pro.completed_services_count} cortes)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {formatWhatsAppUrl(pro.phone, `Hola ${pro.display_name}, te contacto desde mybarber.es para consultar cita contigo.`) && (
              <a
                href={formatWhatsAppUrl(pro.phone, `Hola ${pro.display_name}, te contacto desde mybarber.es para consultar cita contigo.`)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#15803D] text-white text-sm font-medium rounded-lg hover:bg-[#166534] transition-colors"
              >
                <MessageCircle className="w-4 h-4" /> WhatsApp
              </a>
            )}
            {formatTelHref(pro.phone) && (
              <a
                href={formatTelHref(pro.phone)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 border border-[#D8D7D2] text-[#121316] text-sm font-medium rounded-lg hover:border-[#121316]"
              >
                <Phone className="w-4 h-4" /> Llamar
              </a>
            )}
            {onStartChat && (
              <button
                type="button"
                onClick={() => onStartChat({ professionalId: pro.id, contextType: 'pro', contextLabel: pro.display_name })}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 border border-[#121316] text-[#121316] text-sm font-medium rounded-lg hover:bg-[#F8F8F7] cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" /> {t('pro.chat')}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleBookPro()}
              className="flex-1 md:flex-none px-6 py-2.5 bg-[#121316] text-white text-sm font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
            >
              {t('pro.bookWith', { name: pro.display_name.split(' ')[0] })}
            </button>
          </div>
        </div>
      </div>

      {/* Where they work & Home coverage */}
      <div className="grid md:grid-cols-2 gap-6">
        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-2">
          <h2 className="font-display font-semibold text-[#121316]">{t('pro.shopsLinked')}</h2>
          {affiliations.length === 0 ? (
            <p className="text-xs text-[#525866]">{t('pro.independentDesc')}</p>
          ) : (
            affiliations.map((a) => (
              <div key={a.branch_id} className="text-sm text-[#525866] flex items-center justify-between">
                <span>{a.name} — {a.branch_name} ({a.address_line})</span>
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'shop', slug: a.slug })}
                  className="text-xs font-medium text-[#9A6B2F] hover:underline cursor-pointer"
                >
                  {t('pro.viewShop')}
                </button>
              </div>
            ))
          )}
        </div>

        <div className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-2">
          <h2 className="font-display font-semibold text-[#121316]">{t('pro.homeCoverage')}</h2>
          {pro.home_service_enabled ? (
            <div className="text-xs text-[#525866] space-y-1">
              <p className="text-[#15803D] font-medium flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" /> {pro.home_base_city} ({t('mkt.radiusKm', { km: pro.max_radius_km })})
              </p>
              <p>{t('mkt.travelPlus')}<span className="font-mono-num font-semibold text-[#121316]">{formatEur(pro.travel_fee_cents)}</span></p>
              {zones.length > 0 && <p>{zones.join(', ')}</p>}
            </div>
          ) : (
            <p className="text-xs text-[#525866]">{t('pro.shopOnly')}</p>
          )}
        </div>
      </div>

      {/* Interactive Coverage & Location Map */}
      {(Boolean(pro.home_service_enabled) || affiliations.some((a) => Number.isFinite(a.latitude) && Number.isFinite(a.longitude))) && (
        <div className="bg-white border border-[#E6E5E1] rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#121316]">
                Mapa de cobertura y ubicación
              </h2>
              <p className="text-xs text-[#525866]">
                {pro.home_service_enabled
                  ? `Base en ${pro.home_base_city} · Radio de servicio a domicilio de ${pro.max_radius_km} km`
                  : `${primaryShop?.name} · ${primaryShop?.address_line || pro.home_base_city}`}
              </p>
            </div>
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${Number(pro.home_base_lat || primaryShop?.latitude || 40.4168)},${Number(pro.home_base_lng || primaryShop?.longitude || -3.7038)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#D8D7D2] text-[#121316] text-xs font-medium rounded-lg hover:border-[#121316]"
            >
              <Navigation className="w-3.5 h-3.5" /> Abrir en Google Maps
            </a>
          </div>
          <InteractiveMap
            markers={[
              ...(pro.home_service_enabled
                ? [
                    {
                      id: `pro:${pro.id}`,
                      kind: 'pro' as const,
                      title: pro.display_name,
                      subtitle: `Base en ${pro.home_base_city}${zones.length ? ` · ${zones.slice(0, 2).join(', ')}` : ''}`,
                      city: pro.home_base_city,
                      lat: Number(pro.home_base_lat || 40.4168),
                      lng: Number(pro.home_base_lng || -3.7038),
                      ratingAvg: pro.rating_avg,
                      ratingCount: pro.rating_count,
                      travelFeeCents: pro.travel_fee_cents,
                      radiusKm: pro.max_radius_km,
                      phone: pro.phone,
                    },
                  ]
                : []),
              ...affiliations
                .filter((a) => Number.isFinite(a.latitude) && Number.isFinite(a.longitude))
                .map((a) => ({
                  id: `aff:${a.branch_id}`,
                  kind: 'branch' as const,
                  title: `${a.name} · ${a.branch_name}`,
                  subtitle: `${a.address_line}, ${a.city}`,
                  city: a.city,
                  lat: Number(a.latitude),
                  lng: Number(a.longitude),
                  slug: a.slug,
                })),
            ]}
            onOpenDetail={(item) => {
              if (item.kind === 'branch' && item.slug) onNavigate({ view: 'shop', slug: item.slug });
            }}
            showCoverageCircles={true}
            heightClassName="h-[280px] sm:h-[320px]"
            defaultZoom={12}
          />
        </div>
      )}

      {/* Services */}
      <div className="space-y-4">
        <h2 className="font-display text-xl font-bold text-[#121316]">{t('pro.servicesTitle')}</h2>
        <div className="bg-white border border-[#E6E5E1] rounded-xl divide-y divide-[#F0EFEA]">
          {services.map((svc) => (
            <div key={svc.id} className="p-4 flex items-center justify-between gap-4">
              <div>
                <p className="font-medium text-sm text-[#121316]">{svc.name}</p>
                <p className="text-xs text-[#525866]">{svc.category} · {svc.duration_minutes} min · {svc.modality === 'home' ? t('mkt.modeHome') : svc.modality === 'both' ? t('mkt.modeHybrid') : t('mkt.modeShop')}</p>
              </div>
              <div className="flex items-center gap-4">
                <span className="font-mono-num text-sm font-semibold text-[#121316]">{formatEur(svc.price_cents)}</span>
                <button
                  type="button"
                  onClick={() => handleBookPro(svc.id)}
                  className="px-3.5 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
                >
                  {t('pro.choose')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Portable Portfolio */}
      <div className="space-y-4">
        <h2 className="font-display text-xl font-bold text-[#121316]">{t('pro.portfolioTitle')}</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {portfolio.map((item) => (
            <div key={item.id} className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden">
              <div className="aspect-[4/3] bg-[#F3F2EF]">
                {item.media_type === 'video' ? (
                  <video src={safeImageUrl(item.media_url)} controls className="w-full h-full object-cover" />
                ) : (
                  <img src={safeImageUrl(item.media_url)} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                )}
              </div>
              <div className="p-4">
                <p className="font-medium text-sm text-[#121316]">{item.title}</p>
                <p className="text-xs text-[#525866] mt-0.5">{item.category} · {item.likes_count} me gusta</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Reviews */}
      {reviews.length > 0 && (
        <div className="space-y-4">
          <h2 className="font-display text-xl font-bold text-[#121316]">{t('pro.reviewsTitle')}</h2>
          <div className="grid md:grid-cols-2 gap-4">
            {reviews.map((r) => (
              <div key={r.id} className="p-5 bg-white border border-[#E6E5E1] rounded-xl space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[#121316]">{r.client_name}</span>
                  <span className="font-mono-num text-[#9A6B2F] font-semibold">{r.overall_rating}.0 ★</span>
                </div>
                <p className="text-sm text-[#525866]">{r.comment}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
