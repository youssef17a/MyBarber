import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  MapPin,
  Star,
  Heart,
  ArrowRight,
  Scissors,
  LocateFixed,
  Tag,
  Sparkles,
  Home,
  Store,
  X,
  MessageCircle,
  Phone,
  Map as MapIcon,
  List as ListIcon,
} from 'lucide-react';
import {
  AuthUser,
  BarbershopCard,
  FeaturedHeroItem,
  ProfessionalCard,
  PromotionItem,
} from '../types';
import { apiFetch, formatEur, formatTelHref, formatWhatsAppUrl, safeImageUrl } from '../lib/api';
import { AppRoute } from './Navbar';
import { BookingTarget } from './BookingModal';
import { InteractiveMap, MapMarkerItem } from './InteractiveMap';
import { useI18n } from '../lib/i18n';
import { applyClientSeo } from '../lib/seo';

interface MarketplaceViewProps {
  initialModality?: 'all' | 'shop' | 'home';
  user: AuthUser | null;
  onNavigate: (r: AppRoute) => void;
  onBook: (target: BookingTarget) => void;
  onRequireAuth: () => void;
  onOpenBusinessRegister?: (role: 'barbershop_admin' | 'independent_pro') => void;
}

const CREATIVE_EMPTY_EXPERIENCES = [
  {
    id: 'fade',
    label: 'Skin Fade & Diseño',
    headline: 'Tu corte de precisión, sin esperas ni llamadas',
    detail: 'Elige silla, barbero y hora exacta en tiempo real. Confirma en segundos y paga al terminar en el local.',
    meta: '35–45 min · En barbería · Efectivo, Tarjeta o Bizum',
    image: '/src/assets/images/barber_fade_work_1796481143533.jpg',
    Icon: Scissors,
  },
  {
    id: 'beard',
    label: 'Barba & Toalla Caliente',
    headline: 'Ritual clásico cerca de ti',
    detail: 'Compara valoraciones reales de clientes que ya han pasado por el sillón y encuentra tu barbería de confianza.',
    meta: '30–50 min · Reseñas 100% verificadas · Cerca de tu zona',
    image: '/src/assets/images/barber_beard_trim_1796481145808.jpg',
    Icon: Store,
  },
  {
    id: 'home',
    label: 'Barbero a Domicilio',
    headline: 'Un profesional certificado en la puerta de tu casa',
    detail: 'Calculamos cobertura exacta por código postal o GPS, tiempo estimado de llegada y tarifa transparente.',
    meta: 'Equipamiento esterilizado · En tu hogar u hotel',
    image: '/src/assets/images/barber_home_kit_1796481144294.jpg',
    Icon: Home,
  },
] as const;

export function MarketplaceView({
  initialModality = 'all',
  user,
  onNavigate,
  onBook,
  onRequireAuth,
  onOpenBusinessRegister,
}: MarketplaceViewProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [modality, setModality] = useState<'all' | 'shop' | 'home'>(initialModality);
  const [city, setCity] = useState('all');
  const [availableCities, setAvailableCities] = useState<string[]>([]);
  const [specialty, setSpecialty] = useState('all');
  const [availableWithin, setAvailableWithin] = useState<number>(0);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [barbershops, setBarbershops] = useState<BarbershopCard[]>([]);
  const [professionals, setProfessionals] = useState<ProfessionalCard[]>([]);
  const [featuredHero, setFeaturedHero] = useState<FeaturedHeroItem | null>(null);
  const [promotions, setPromotions] = useState<PromotionItem[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [maxDistanceKm, setMaxDistanceKm] = useState<number>(0);
  const [geoMessage, setGeoMessage] = useState('');
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [creativeIdx, setCreativeIdx] = useState(0);

  useEffect(() => {
    setModality(initialModality);
  }, [initialModality]);

  useEffect(() => {
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    if (modality === 'home' || pathname === '/domicilio') {
      applyClientSeo({
        title: 'Barbero a Domicilio en España – MYBARBER',
        description:
          'Reserva un barbero profesional a domicilio con cálculo exacto de cobertura, equipamiento esterilizado y precios claros en mybarber.es.',
        path: '/domicilio',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Service',
          name: 'Servicio de Barbero y Peluquería a Domicilio MYBARBER',
          provider: { '@type': 'Organization', name: 'MYBARBER', url: window.location.origin },
          areaServed: 'ES',
        },
      });
    } else if (pathname === '/explorar') {
      applyClientSeo({
        title: 'Explorar Barberías y Peluquerías Cerca de Ti – MYBARBER',
        description:
          'Compara barberías con local físico y peluqueros a domicilio por ciudad, valoración y disponibilidad inmediata en mybarber.es.',
        path: '/explorar',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: 'Barberías verificadas en MYBARBER',
          itemListElement: barbershops.slice(0, 15).map((s, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            name: s.name,
            url: `${window.location.origin}/barberia/${s.slug}`,
          })),
        },
      });
    } else {
      applyClientSeo({
        title: 'MYBARBER – Reserva tu Barbería y Barbero a Domicilio',
        description:
          'Encuentra barberías verificadas y barberos a domicilio cerca de ti en España. Compara trabajos reales, consulta disponibilidad y reserva online en mybarber.es.',
        path: '/',
        jsonLd: {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Organization',
              name: 'MYBARBER',
              url: window.location.origin,
              logo: `${window.location.origin}/favicon.svg`,
            },
            {
              '@type': 'WebSite',
              name: 'MYBARBER',
              url: window.location.origin,
              inLanguage: 'es-ES',
              potentialAction: {
                '@type': 'SearchAction',
                target: `${window.location.origin}/explorar?q={search_term_string}`,
                'query-input': 'required name=search_term_string',
              },
            },
          ],
        },
      });
    }
  }, [modality, barbershops]);

  useEffect(() => {
    setLoading(true);
    setFetchError('');
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (modality !== 'all') params.set('modality', modality);
    if (city !== 'all') params.set('city', city);
    if (specialty !== 'all') params.set('specialty', specialty);
    if (availableWithin > 0) params.set('available_within', String(availableWithin));
    if (userLocation) {
      params.set('lat', String(userLocation.lat));
      params.set('lng', String(userLocation.lng));
      if (maxDistanceKm > 0) params.set('max_distance_km', String(maxDistanceKm));
    }

    apiFetch<{
      availableCities?: string[];
      featuredHero?: FeaturedHeroItem | null;
      barbershops: BarbershopCard[];
      professionals: ProfessionalCard[];
      promotions: PromotionItem[];
    }>(`/marketplace/discover?${params.toString()}`)
      .then((res) => {
        setBarbershops(res.barbershops);
        setProfessionals(res.professionals);
        setPromotions(res.promotions);
        setAvailableCities(res.availableCities || []);
        setFeaturedHero(res.featuredHero ?? null);
      })
      .catch((err) => setFetchError((err as Error).message || 'No se pudo cargar el catálogo.'))
      .finally(() => setLoading(false));
  }, [query, modality, city, specialty, availableWithin, userLocation, maxDistanceKm]);

  const toggleFavorite = async (targetType: 'barbershop' | 'professional', targetId: string) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ favorited: boolean }>('/favorites/toggle', {
        method: 'POST',
        body: JSON.stringify({ targetType, targetId }),
      });
      setFavorites((prev) => {
        const next = new Set(prev);
        if (res.favorited) next.add(targetId);
        else next.delete(targetId);
        return next;
      });
    } catch {
      // ignore
    }
  };

  const requestUserLocation = (switchToMap = false) => {
    if (!navigator.geolocation) {
      setGeoMessage(t('mkt.geoUnsupported'));
      return;
    }
    setGeoMessage('Obteniendo tu ubicación GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextCoords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setUserLocation(nextCoords);
        setCity('all');
        setGeoMessage(
          `GPS activo (${nextCoords.lat.toFixed(3)}, ${nextCoords.lng.toFixed(3)}) · Ordenado por cercanía`
        );
        if (switchToMap) setViewMode('map');
      },
      () => setGeoMessage(t('mkt.geoDenied')),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const clearUserLocation = () => {
    setUserLocation(null);
    setMaxDistanceKm(0);
    setGeoMessage('');
  };

  const selectCityFilter = (nextCity: string) => {
    setCity(nextCity);
    if (nextCity !== 'all') {
      setMaxDistanceKm(0);
    }
  };

  const mapMarkers: MapMarkerItem[] = useMemo(() => {
    const list: MapMarkerItem[] = [];
    if (modality !== 'home') {
      for (const shop of barbershops) {
        list.push({
          id: `shop:${shop.id}`,
          kind: 'shop',
          title: shop.name,
          subtitle: `${shop.address_line}, ${shop.city}`,
          city: shop.city,
          lat: shop.latitude,
          lng: shop.longitude,
          ratingAvg: shop.rating_avg,
          ratingCount: shop.rating_count,
          priceCents: shop.min_price_cents,
          distanceKm: shop.distance_km,
          slug: shop.slug,
          phone: shop.phone,
        });
      }
    }
    if (modality !== 'shop') {
      for (const pro of professionals.filter((p) => p.home_service_enabled)) {
        list.push({
          id: `pro:${pro.id}`,
          kind: 'pro',
          title: pro.display_name,
          subtitle: `${pro.home_base_city}${pro.coverage_zones.length ? ` · ${pro.coverage_zones.slice(0, 2).join(', ')}` : ''}`,
          city: pro.home_base_city,
          lat: pro.home_base_lat,
          lng: pro.home_base_lng,
          ratingAvg: pro.rating_avg,
          ratingCount: pro.rating_count,
          priceCents: pro.min_price_cents,
          travelFeeCents: pro.travel_fee_cents,
          distanceKm: pro.distance_km,
          radiusKm: pro.max_radius_km,
          slug: pro.slug,
          phone: pro.phone,
        });
      }
    }
    return list;
  }, [barbershops, professionals, modality]);

  const activeExperience = CREATIVE_EMPTY_EXPERIENCES[creativeIdx] || CREATIVE_EMPTY_EXPERIENCES[0];
  const heroImageFallback =
    featuredHero?.type === 'pro'
      ? '/src/assets/images/barber_home_kit_1796481144294.jpg'
      : '/src/assets/images/hero_barbershop_studio_1796481143731.jpg';

  return (
    <div className="space-y-16 pb-20">
      {/* Editorial Hero Split */}
      <section className="border-b border-[#E6E5E1] bg-white">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-10 lg:py-14">
          <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <p className="text-xs font-medium text-[#9A6B2F] tracking-wide">
                  {t('mkt.kicker')}
                </p>
                <h1 className="font-display text-[clamp(2.25rem,3.6vw,3.35rem)] font-bold tracking-tight leading-[1.08] text-[#121316] text-balance">
                  {t('mkt.title')}
                </h1>
                <p className="text-base text-[#525866] leading-relaxed max-w-xl">
                  {t('mkt.subtitle')}
                </p>
              </div>

              {/* Search Bar */}
              <div className="p-3 bg-[#F8F8F7] border border-[#E6E5E1] rounded-xl space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#525866] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t('mkt.searchPlaceholder')}
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                    />
                  </div>
                  <select
                    value={city}
                    onChange={(e) => selectCityFilter(e.target.value)}
                    aria-label={t('mkt.allCities')}
                    className="px-3 py-2.5 text-sm bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                  >
                    <option value="all">{t('mkt.allCities')}</option>
                    {availableCities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Quick City Filter Pills */}
                {availableCities.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[#525866] inline-flex items-center gap-1 mr-0.5">
                      <MapPin className="w-3 h-3 text-[#9A6B2F]" /> Ciudad:
                    </span>
                    <button
                      type="button"
                      onClick={() => selectCityFilter('all')}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                        city === 'all'
                          ? 'bg-[#121316] text-white border-[#121316]'
                          : 'bg-white text-[#525866] border-[#D8D7D2] hover:border-[#121316]'
                      }`}
                    >
                      Todas
                    </button>
                    {availableCities.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => selectCityFilter(c)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                          city === c
                            ? 'bg-[#121316] text-white border-[#121316]'
                            : 'bg-white text-[#525866] border-[#D8D7D2] hover:border-[#121316]'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                )}

                {/* Quick Interactive Filters */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EAE9E4] rounded-lg">
                    {[
                      { id: 'all', label: t('mkt.filterAll') },
                      { id: 'shop', label: t('mkt.filterShop') },
                      { id: 'home', label: t('mkt.filterHome') },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setModality(m.id as 'all' | 'shop' | 'home')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          modality === m.id ? 'bg-white text-[#121316] shadow-xs' : 'text-[#525866] hover:text-[#121316]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => requestUserLocation(false)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        userLocation
                          ? 'bg-[#121316] text-white'
                          : 'bg-white border border-[#D8D7D2] text-[#121316] hover:border-[#121316]'
                      }`}
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      {t('mkt.nearMe')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (userLocation) setViewMode('map');
                        else requestUserLocation(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-white border border-[#D8D7D2] text-[#121316] hover:border-[#121316] transition-colors cursor-pointer"
                    >
                      <MapIcon className="w-3.5 h-3.5 text-[#9A6B2F]" />
                      Ver en mapa
                    </button>
                    {userLocation && (
                      <button
                        type="button"
                        onClick={clearUserLocation}
                        title="Quitar filtro GPS"
                        className="p-1.5 text-[#525866] hover:text-[#121316] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {userLocation && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#E6E5E1]">
                    <span className="text-[11px] font-medium text-[#525866] mr-1">Radio cerca de ti:</span>
                    {[0, 5, 10, 25, 50].map((km) => (
                      <button
                        key={km}
                        type="button"
                        onClick={() => setMaxDistanceKm(km)}
                        className={`px-2.5 py-1 text-[11px] font-mono-num font-medium rounded-md border transition-colors cursor-pointer ${
                          maxDistanceKm === km
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white text-[#525866] border-[#D8D7D2] hover:border-[#121316]'
                        }`}
                      >
                        {km === 0 ? 'Sin límite' : `≤ ${km} km`}
                      </button>
                    ))}
                  </div>
                )}

                {geoMessage && <p className="text-xs text-[#15803D] font-medium">{geoMessage}</p>}
              </div>
            </div>

            {/* Dynamic Right Hero: Top-rated active barbershop (or top pro, or creative end-user showcase when empty) */}
            <div className="lg:col-span-6">
              {featuredHero ? (
                <div className="relative h-full min-h-[300px] rounded-xl overflow-hidden border border-[#E6E5E1] bg-[#1C1E22]">
                  <img
                    src={safeImageUrl(featuredHero.imageUrl) || heroImageFallback}
                    alt={featuredHero.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/15" />

                  <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2 text-white text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium tracking-wide uppercase text-[#F6E3BA]">
                      <Sparkles className="w-3.5 h-3.5" />
                      {featuredHero.type === 'shop' ? 'Mejor valorada en MYBARBER' : 'Profesional destacado'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num font-semibold bg-black/55 backdrop-blur-xs px-2.5 py-1 rounded-md border border-white/15">
                      <Star className="w-3.5 h-3.5 fill-[#F6E3BA] text-[#F6E3BA]" />
                      {featuredHero.ratingAvg.toFixed(1)} ({featuredHero.ratingCount})
                    </span>
                  </div>

                  <div className="absolute bottom-5 left-5 right-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-white">
                    <div className="space-y-1">
                      <p className="text-xs text-white/80 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#F6E3BA]" />
                        {featuredHero.city}
                        {featuredHero.addressLine ? ` · ${featuredHero.addressLine}` : ''}
                      </p>
                      <h2 className="font-display text-xl sm:text-2xl font-bold leading-tight">
                        {featuredHero.name}
                      </h2>
                      <p className="text-xs font-mono-num text-white/85">
                        {t('mkt.from')} {formatEur(featuredHero.minPriceCents)} · Pago presencial en persona
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {formatWhatsAppUrl(featuredHero.phone, `Hola ${featuredHero.name}, te escribo desde mybarber.es para consultar una cita.`) && (
                        <a
                          href={formatWhatsAppUrl(featuredHero.phone, `Hola ${featuredHero.name}, te escribo desde mybarber.es para consultar una cita.`)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Contactar por WhatsApp"
                          className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-[#15803D] text-white text-xs font-semibold rounded-lg hover:bg-[#166534] whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                        </a>
                      )}
                      {formatTelHref(featuredHero.phone) && (
                        <a
                          href={formatTelHref(featuredHero.phone)}
                          title="Llamar al móvil"
                          className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-black/55 text-white border border-white/25 text-xs font-semibold rounded-lg hover:bg-black/75 whitespace-nowrap"
                        >
                          <Phone className="w-3.5 h-3.5" /> Llamar
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(
                            featuredHero.type === 'pro'
                              ? { view: 'pro', slug: featuredHero.slug }
                              : { view: 'shop', slug: featuredHero.slug }
                          )
                        }
                        className="px-4 py-2.5 bg-white text-[#121316] text-xs font-semibold rounded-lg hover:bg-[#F3F2EF] whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
                      >
                        {featuredHero.type === 'pro' ? 'Ver profesional' : t('mkt.viewShop')}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="relative h-full min-h-[300px] rounded-xl overflow-hidden border border-[#272A30] bg-[#121316] text-white flex flex-col justify-between p-5 sm:p-6">
                  <img
                    src={activeExperience.image}
                    alt={activeExperience.label}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover opacity-30 transition-opacity duration-300"
                  />
                  <div className="relative z-10 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#F6E3BA]">
                        Experiencia MYBARBER
                      </span>
                      <div className="flex flex-wrap gap-1 bg-black/45 p-1 rounded-lg border border-white/10">
                        {CREATIVE_EMPTY_EXPERIENCES.map((exp, idx) => (
                          <button
                            key={exp.id}
                            type="button"
                            onClick={() => setCreativeIdx(idx)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                              creativeIdx === idx
                                ? 'bg-white text-[#121316]'
                                : 'text-white/75 hover:text-white'
                            }`}
                          >
                            {exp.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 pt-1">
                      <div className="inline-flex items-center gap-2 text-xs text-[#F6E3BA]">
                        <activeExperience.Icon className="w-4 h-4" />
                        <span className="font-mono-num">{activeExperience.meta}</span>
                      </div>
                      <h2 className="font-display text-xl sm:text-2xl font-bold leading-snug text-white">
                        {activeExperience.headline}
                      </h2>
                      <p className="text-xs sm:text-sm text-white/80 leading-relaxed max-w-lg">
                        {activeExperience.detail}
                      </p>
                    </div>
                  </div>

                  <div className="relative z-10 pt-5 mt-5 border-t border-white/15 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => requestUserLocation(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white text-[#121316] text-xs font-semibold rounded-lg hover:bg-[#F3F2EF] cursor-pointer"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      Ver mapa cerca de mí
                    </button>
                    {onOpenBusinessRegister && (
                      <button
                        type="button"
                        onClick={() => onOpenBusinessRegister('barbershop_admin')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/30 text-white text-xs font-medium rounded-lg hover:bg-white/10 cursor-pointer"
                      >
                        ¿Tienes barbería? Regístrala <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 4-column Value Strip below hero */}
          <div className="mt-10 pt-8 border-t border-[#E6E5E1] grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="font-mono-num text-lg font-semibold text-[#121316]">{t('mkt.val1Title')}</p>
              <p className="text-xs text-[#525866] mt-0.5">{t('mkt.val1Desc')}</p>
            </div>
            <div>
              <p className="font-mono-num text-lg font-semibold text-[#121316]">{t('mkt.val2Title')}</p>
              <p className="text-xs text-[#525866] mt-0.5">{t('mkt.val2Desc')}</p>
            </div>
            <div>
              <p className="font-mono-num text-lg font-semibold text-[#121316]">{t('mkt.val3Title')}</p>
              <p className="text-xs text-[#525866] mt-0.5">{t('mkt.val3Desc')}</p>
            </div>
            <div>
              <p className="font-mono-num text-lg font-semibold text-[#121316]">{t('mkt.val4Title')}</p>
              <p className="text-xs text-[#525866] mt-0.5">{t('mkt.val4Desc')}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Filter Toolbar + List/Map Switcher */}
      <section className="max-w-[1280px] mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#E6E5E1]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#525866] mr-1">{t('mkt.specialty')}</span>
            {['all', 'Degradados', 'Barba', 'Corte Clásico', 'Corte Moderno'].map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpecialty(sp)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  specialty === sp
                    ? 'bg-[#121316] text-white border-[#121316]'
                    : 'bg-white text-[#525866] border-[#E6E5E1] hover:border-[#121316]'
                }`}
              >
                {sp === 'all' ? t('mkt.allSpecialties') : sp}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={availableWithin}
              onChange={(e) => setAvailableWithin(Number(e.target.value))}
              aria-label={t('mkt.anyTime')}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-[#E6E5E1] rounded-lg focus:outline-none focus:border-[#121316]"
            >
              <option value={0}>{t('mkt.anyTime')}</option>
              <option value={30}>{t('mkt.avail30')}</option>
              <option value={60}>{t('mkt.avail60')}</option>
              <option value={120}>{t('mkt.avail120')}</option>
            </select>

            <div className="flex p-0.5 bg-[#EAE9E4] rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'list' ? 'bg-white text-[#121316]' : 'text-[#525866]'
                }`}
              >
                <ListIcon className="w-3.5 h-3.5" />
                {t('mkt.list')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'map' ? 'bg-white text-[#121316]' : 'text-[#525866]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                {t('mkt.map')}
              </button>
            </div>
          </div>
        </div>

        {fetchError && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-[#DC2626] font-medium">
            {fetchError}
          </div>
        )}

        {/* Free Open-Source Leaflet / OpenStreetMap View */}
        {viewMode === 'map' && (
          <div className="bg-white border border-[#E6E5E1] rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#121316]">{t('mkt.mapTitle')}</h2>
                <p className="text-xs text-[#525866]">
                  {t('mkt.mapSub')} · Mapas gratuitos OpenStreetMap / CARTO
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={city}
                  onChange={(e) => selectCityFilter(e.target.value)}
                  aria-label="Filtrar por ciudad en el mapa"
                  className="px-2.5 py-1.5 text-xs font-medium bg-[#F8F8F7] border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                >
                  <option value="all">{t('mkt.allCities')}</option>
                  {availableCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => requestUserLocation(false)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    userLocation
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-[#F8F8F7] text-[#121316] border-[#D8D7D2] hover:border-[#121316]'
                  }`}
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  {userLocation ? 'Actualizar mi GPS' : 'Usar mi ubicación GPS'}
                </button>
                {userLocation && (
                  <select
                    value={maxDistanceKm}
                    onChange={(e) => setMaxDistanceKm(Number(e.target.value))}
                    aria-label="Radio de búsqueda"
                    className="px-2.5 py-1.5 text-xs font-mono-num font-medium bg-[#F8F8F7] border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                  >
                    <option value={0}>Todo el mapa</option>
                    <option value={5}>Radio ≤ 5 km</option>
                    <option value={10}>Radio ≤ 10 km</option>
                    <option value={25}>Radio ≤ 25 km</option>
                    <option value={50}>Radio ≤ 50 km</option>
                  </select>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[#525866]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#121316] border border-[#9A6B2F]" />
                {barbershops.length} barberías
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#15803D]" />
                {professionals.filter((p) => p.home_service_enabled).length} a domicilio
              </span>
              {userLocation && (
                <span className="inline-flex items-center gap-1.5 text-[#2563EB] font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" />
                  Tu GPS{maxDistanceKm > 0 ? ` (radio ${maxDistanceKm} km)` : ''}
                </span>
              )}
            </div>

            <InteractiveMap
              markers={mapMarkers}
              userLocation={userLocation}
              searchRadiusKm={userLocation ? maxDistanceKm : 0}
              selectedId={selectedMapId}
              onSelectMarker={(item) => setSelectedMapId(item.id)}
              onOpenDetail={(item) => {
                if (!item.slug) return;
                onNavigate(item.kind === 'pro' ? { view: 'pro', slug: item.slug } : { view: 'shop', slug: item.slug });
              }}
              heightClassName="h-[420px] sm:h-[500px]"
              emptyLabel="No hay establecimientos o barberos en esta selección todavía."
            />

            {mapMarkers.length > 0 && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                {mapMarkers.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedMapId(item.id)}
                    className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                      selectedMapId === item.id
                        ? 'border-[#121316] bg-[#FAF7F2]'
                        : 'border-[#E6E5E1] bg-[#F8F8F7] hover:border-[#121316]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className={item.kind === 'pro' ? 'text-[#15803D]' : 'text-[#9A6B2F]'}>
                        {item.kind === 'pro' ? `A domicilio · ${item.radiusKm || 10} km` : item.city}
                      </span>
                      {typeof item.distanceKm === 'number' && (
                        <span className="font-mono-num text-[#15803D]">a {item.distanceKm.toFixed(1)} km</span>
                      )}
                    </div>
                    <p className="font-display font-semibold text-sm text-[#121316] truncate">{item.title}</p>
                    <p className="text-xs text-[#525866] truncate">{item.subtitle}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Barbershops Section */}
        {modality !== 'home' && (
          <div className="space-y-5">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-2xl font-bold text-[#121316]">{t('mkt.shopsHeading')}</h2>
              <span className="text-xs font-mono-num text-[#525866]">{barbershops.length} {t('mkt.establishmentsCount')}</span>
            </div>

            {loading ? (
              <div className="grid md:grid-cols-2 gap-6">
                {[1, 2].map((n) => <div key={n} className="h-64 bg-white border border-[#E6E5E1] rounded-xl animate-pulse" />)}
              </div>
            ) : barbershops.length === 0 ? (
              <div className="py-10 px-6 border border-[#E6E5E1] bg-white rounded-xl text-center space-y-3">
                <p className="text-sm text-[#525866]">{t('mkt.noShops')}</p>
                {onOpenBusinessRegister && (
                  <button
                    type="button"
                    onClick={() => onOpenBusinessRegister('barbershop_admin')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
                  >
                    Registrar mi barbería <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-6">
                {barbershops.map((shop) => (
                  <article key={shop.id} className="bg-white border border-[#E6E5E1] rounded-xl overflow-hidden flex flex-col">
                    <div className="relative aspect-[16/9] bg-[#1C1E22] overflow-hidden">
                      {safeImageUrl(shop.cover_url) ? (
                        <img
                          src={safeImageUrl(shop.cover_url)}
                          alt={shop.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white/60">
                          <Scissors className="w-8 h-8" />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleFavorite('barbershop', shop.id)}
                        aria-label={shop.name}
                        className="absolute top-3 right-3 p-2 bg-white/90 hover:bg-white rounded-lg text-[#121316] cursor-pointer"
                      >
                        <Heart className={`w-4 h-4 ${favorites.has(shop.id) ? 'fill-[#DC2626] text-[#DC2626]' : ''}`} />
                      </button>
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-lg font-semibold text-[#121316]">{shop.name}</h3>
                          <span className="inline-flex items-center gap-1 text-xs font-mono-num font-semibold text-[#121316]">
                            <Star className="w-3.5 h-3.5 fill-[#9A6B2F] text-[#9A6B2F]" />
                            {shop.rating_avg.toFixed(1)} ({shop.rating_count})
                          </span>
                        </div>
                        <p className="text-xs text-[#525866]">
                          {shop.city} · {shop.address_line} · {shop.branch_count} {t('mkt.branches')} · {t('mkt.from')}{' '}
                          <span className="font-mono-num font-medium text-[#121316]">{formatEur(shop.min_price_cents)}</span>
                          {typeof shop.distance_km === 'number' && (
                            <span className="font-mono-num font-semibold text-[#15803D]"> · a {shop.distance_km.toFixed(1)} km</span>
                          )}
                        </p>
                        <p className="text-sm text-[#525866] line-clamp-2 pt-1">{shop.description}</p>
                        {shop.accepted_payment_methods && shop.accepted_payment_methods.length > 0 && (
                          <p className="text-[11px] text-[#525866] pt-0.5">
                            {t('pay.acceptedMethods')}:{' '}
                            <span className="font-medium text-[#121316]">
                              {shop.accepted_payment_methods.map((m) => t(`pay.${m}`)).join(' · ')}
                            </span>
                          </p>
                        )}
                      </div>

                      <div className="pt-3 border-t border-[#F0EFEA] flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigate({ view: 'shop', slug: shop.slug })}
                          className="text-xs font-medium text-[#121316] hover:text-[#9A6B2F] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {t('mkt.viewServicesTeam')} <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {formatWhatsAppUrl(shop.phone, `Hola ${shop.name}, os contacto desde mybarber.es para consultar cita.`) && (
                            <a
                              href={formatWhatsAppUrl(shop.phone, `Hola ${shop.name}, os contacto desde mybarber.es para consultar cita.`)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`WhatsApp a ${shop.name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#15803D]/35 bg-[#15803D]/10 text-[#15803D] hover:bg-[#15803D] hover:text-white text-xs font-medium rounded-lg transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                            </a>
                          )}
                          {formatTelHref(shop.phone) && (
                            <a
                              href={formatTelHref(shop.phone)}
                              title={`Llamar a ${shop.name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8D7D2] text-[#121316] hover:border-[#121316] text-xs font-medium rounded-lg"
                            >
                              <Phone className="w-3.5 h-3.5" /> Llamar
                            </a>
                          )}
                          {shop.services.length > 0 && (
                            <button
                              type="button"
                              onClick={() => onNavigate({ view: 'shop', slug: shop.slug })}
                              className="px-3.5 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
                            >
                              {t('mkt.bookAppt')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Home-Service Professionals Section */}
        {modality !== 'shop' && (
          <div className="space-y-5">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-2xl font-bold text-[#121316]">
                {t('mkt.homeProsHeading')}
              </h2>
              <span className="text-xs font-mono-num text-[#525866]">{professionals.length} {t('mkt.homeCount')}</span>
            </div>

            {professionals.length === 0 ? (
              <p className="text-sm text-[#525866] py-8 border border-[#E6E5E1] bg-white rounded-xl text-center">
                {t('mkt.noHomePros')}
              </p>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {professionals.map((pro) => (
                  <article key={pro.id} className="bg-white border border-[#E6E5E1] rounded-xl p-5 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-lg overflow-hidden bg-[#F3F2EF] border border-[#E6E5E1] shrink-0">
                            {safeImageUrl(pro.avatar_url) ? (
                              <img
                                src={safeImageUrl(pro.avatar_url)}
                                alt={pro.display_name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-sm font-semibold text-[#525866]">
                                {pro.display_name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                          </div>
                          <div>
                            <h3 className="font-display font-semibold text-[#121316] leading-tight">{pro.display_name}</h3>
                            <p className="text-xs text-[#525866] mt-0.5">
                              {pro.home_base_city} · {pro.work_mode === 'home' ? t('mkt.modeHome') : pro.work_mode === 'hybrid' ? t('mkt.modeHybrid') : t('mkt.modeShop')}
                              {typeof pro.distance_km === 'number' && (
                                <span className="font-mono-num font-semibold text-[#15803D]"> · {pro.distance_km.toFixed(1)} km</span>
                              )}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleFavorite('professional', pro.id)}
                          aria-label={pro.display_name}
                          className="text-[#525866] hover:text-[#DC2626] cursor-pointer"
                        >
                          <Heart className={`w-4 h-4 ${favorites.has(pro.id) ? 'fill-[#DC2626] text-[#DC2626]' : ''}`} />
                        </button>
                      </div>

                      <div className="text-xs text-[#525866] space-y-1">
                        <p className="text-[#121316] font-medium">
                          {pro.specialties.join(' · ')}
                        </p>
                        <p className="font-mono-num">
                          {pro.rating_avg.toFixed(1)} ★ ({pro.rating_count}) · Radio {pro.max_radius_km} km
                        </p>
                        {pro.next_slot_label && (
                          <p className="text-[#15803D] font-medium font-mono-num">{t('mkt.nextSlot')} {pro.next_slot_label}</p>
                        )}
                        {pro.accepted_payment_methods && pro.accepted_payment_methods.length > 0 && (
                          <p className="text-[11px] text-[#525866]">
                            {pro.accepted_payment_methods.map((m) => t(`pay.${m}`)).join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#F0EFEA] space-y-2.5">
                      {(formatWhatsAppUrl(pro.phone) || formatTelHref(pro.phone)) && (
                        <div className="flex items-center gap-1.5">
                          {formatWhatsAppUrl(pro.phone, `Hola ${pro.display_name}, te contacto desde mybarber.es para consultar disponibilidad a domicilio.`) && (
                            <a
                              href={formatWhatsAppUrl(pro.phone, `Hola ${pro.display_name}, te contacto desde mybarber.es para consultar disponibilidad a domicilio.`)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 border border-[#15803D]/35 bg-[#15803D]/10 text-[#15803D] hover:bg-[#15803D] hover:text-white text-xs font-medium rounded-lg transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                            </a>
                          )}
                          {formatTelHref(pro.phone) && (
                            <a
                              href={formatTelHref(pro.phone)}
                              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 border border-[#D8D7D2] text-[#121316] hover:border-[#121316] text-xs font-medium rounded-lg"
                            >
                              <Phone className="w-3.5 h-3.5" /> Llamar
                            </a>
                          )}
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigate({ view: 'pro', slug: pro.slug })}
                          className="text-xs font-medium text-[#121316] hover:text-[#9A6B2F] cursor-pointer"
                        >
                          {t('mkt.viewPortfolio')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onBook({
                              barbershopId: pro.barbershop_id,
                              barbershopName: pro.barbershop_name,
                              branchId: pro.branch_id || null,
                              branchName: null,
                              professionalId: pro.id,
                              professionalName: pro.display_name,
                              supportsShop: pro.work_mode !== 'home',
                              supportsHome: Boolean(pro.home_service_enabled),
                              acceptedPaymentMethods: pro.accepted_payment_methods,
                              services: pro.services,
                            })
                          }
                          className="px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
                        >
                          {t('mkt.book')}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Active Promotions Strip */}
        {promotions.length > 0 && (
          <div className="bg-white border border-[#E6E5E1] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#121316] flex items-center gap-2">
                <Tag className="w-4 h-4 text-[#9A6B2F]" />
                {t('mkt.promosTitle')}
              </h2>
              <span className="text-xs text-[#525866]">{t('mkt.promosHint')}</span>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              {promotions.map((promo) => (
                <div key={promo.id} className="p-4 bg-[#F8F8F7] border border-[#E6E5E1] rounded-lg flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium text-sm text-[#121316]">{promo.title}</p>
                    <p className="text-xs text-[#525866] mt-0.5">{promo.description}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono-num text-xs font-semibold text-[#9A6B2F] block">-{promo.discount_percent}%</span>
                    <span className="font-mono-num text-xs font-bold text-[#121316]">{promo.coupon_code}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
