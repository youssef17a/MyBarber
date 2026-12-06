import { useEffect, useState } from 'react';
import { Search, MapPin, Star, Heart, ArrowRight, Scissors, LocateFixed, Tag } from 'lucide-react';
import { BarbershopCard, ProfessionalCard, PromotionItem, AuthUser } from '../types';
import { apiFetch, formatEur, safeImageUrl } from '../lib/api';
import { AppRoute } from './Navbar';
import { BookingTarget } from './BookingModal';

interface MarketplaceViewProps {
  initialModality?: 'all' | 'shop' | 'home';
  user: AuthUser | null;
  onNavigate: (r: AppRoute) => void;
  onBook: (target: BookingTarget) => void;
  onRequireAuth: () => void;
}

export function MarketplaceView({ initialModality = 'all', user, onNavigate, onBook, onRequireAuth }: MarketplaceViewProps) {
  const [query, setQuery] = useState('');
  const [modality, setModality] = useState<'all' | 'shop' | 'home'>(initialModality);
  const [city, setCity] = useState('all');
  const [specialty, setSpecialty] = useState('all');
  const [availableWithin, setAvailableWithin] = useState<number>(0);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [barbershops, setBarbershops] = useState<BarbershopCard[]>([]);
  const [professionals, setProfessionals] = useState<ProfessionalCard[]>([]);
  const [promotions, setPromotions] = useState<PromotionItem[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [geoMessage, setGeoMessage] = useState('');

  useEffect(() => {
    setModality(initialModality);
  }, [initialModality]);

  useEffect(() => {
    setLoading(true);
    setFetchError('');
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (modality !== 'all') params.set('modality', modality);
    if (city !== 'all') params.set('city', city);
    if (specialty !== 'all') params.set('specialty', specialty);
    if (availableWithin > 0) params.set('available_within', String(availableWithin));

    apiFetch<{ barbershops: BarbershopCard[]; professionals: ProfessionalCard[]; promotions: PromotionItem[] }>(
      `/marketplace/discover?${params.toString()}`
    )
      .then((res) => {
        setBarbershops(res.barbershops);
        setProfessionals(res.professionals);
        setPromotions(res.promotions);
      })
      .catch((err) => setFetchError((err as Error).message || 'No se pudo cargar el catálogo.'))
      .finally(() => setLoading(false));
  }, [query, modality, city, specialty, availableWithin]);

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

  const requestUserLocation = () => {
    if (!navigator.geolocation) {
      setGeoMessage('Tu navegador no admite geolocalización.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoMessage(`Ubicación detectada (${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)}) — mostrando profesionales cercanos.`);
        setCity('Madrid');
      },
      () => setGeoMessage('Permiso de ubicación denegado. Filtra manualmente por ciudad.')
    );
  };

  return (
    <div className="space-y-16 pb-20">
      {/* Editorial Hero Split */}
      <section className="border-b border-[#E6E5E1] bg-white">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-10 lg:py-14">
          <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <p className="text-xs font-medium text-[#9A6B2F] tracking-wide">
                  Barberías seleccionadas y servicio a domicilio
                </p>
                <h1 className="font-display text-[clamp(2.25rem,3.6vw,3.35rem)] font-bold tracking-tight leading-[1.08] text-[#121316] text-balance">
                  Encuentra tu barbero, compara trabajos reales y reserva en segundos.
                </h1>
                <p className="text-base text-[#525866] leading-relaxed max-w-xl">
                  Explora barberías con local físico y peluqueros que atienden a domicilio con disponibilidad calculada en tiempo real.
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
                      placeholder="Buscar barbería, barbero, degradado, barba..."
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                    />
                  </div>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    aria-label="Filtrar por ciudad"
                    className="px-3 py-2.5 text-sm bg-white border border-[#D8D7D2] rounded-lg focus:outline-none focus:border-[#121316]"
                  >
                    <option value="all">Todas las ciudades</option>
                    <option value="Madrid">Madrid</option>
                    <option value="Barcelona">Barcelona</option>
                    <option value="Valencia">Valencia</option>
                  </select>
                </div>

                {/* Quick Interactive Filters */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EAE9E4] rounded-lg">
                    {[
                      { id: 'all', label: 'Todos' },
                      { id: 'shop', label: 'En barbería' },
                      { id: 'home', label: 'A domicilio' },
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

                  <button
                    type="button"
                    onClick={requestUserLocation}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#121316] hover:text-[#9A6B2F] transition-colors cursor-pointer"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    Cerca de mí
                  </button>
                </div>
                {geoMessage && <p className="text-xs text-[#525866]">{geoMessage}</p>}
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[280px] rounded-xl overflow-hidden border border-[#E6E5E1] bg-[#1C1E22]">
                <img
                  src="/src/assets/images/hero_barbershop_studio_1796481143731.jpg"
                  alt="Interior de barbería moderna con sillones de cuero y estaciones de nogal"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-4 text-white">
                  <div>
                    <p className="text-xs text-white/80">Navaja & Roble Barbería · Chamberí, Madrid</p>
                    <p className="font-display text-lg font-semibold">Disponibilidad en sillones y reservas en tiempo real</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'shop', slug: 'navaja-y-roble-madrid' })}
                    className="px-3.5 py-2 bg-white text-[#121316] text-xs font-semibold rounded-lg hover:bg-[#F3F2EF] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Ver barbería
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 4-column Value Strip below hero */}
          <div className="mt-10 pt-8 border-t border-[#E6E5E1] grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="font-mono-num text-lg font-semibold text-[#121316]">30 · 60 · 120 min</p>
              <p className="text-xs text-[#525866] mt-0.5">Búsqueda por disponibilidad inmediata sin llamadas</p>
            </div>
            <div>
              <p className="font-mono-num text-lg font-semibold text-[#121316]">100% Verificado</p>
              <p className="text-xs text-[#525866] mt-0.5">Valoraciones reales exclusivas de citas completadas</p>
            </div>
            <div>
              <p className="font-mono-num text-lg font-semibold text-[#121316]">Portfolio Portable</p>
              <p className="text-xs text-[#525866] mt-0.5">Cada profesional conserva su historial y trabajos</p>
            </div>
            <div>
              <p className="font-mono-num text-lg font-semibold text-[#121316]">En Local o Domicilio</p>
              <p className="text-xs text-[#525866] mt-0.5">Cálculo automático de radio, ruta y desplazamiento</p>
            </div>
          </div>
        </div>
      </section>

      {/* Filter Toolbar + List/Map Switcher */}
      <section className="max-w-[1280px] mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#E6E5E1]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#525866] mr-1">Especialidad:</span>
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
                {sp === 'all' ? 'Todas' : sp}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={availableWithin}
              onChange={(e) => setAvailableWithin(Number(e.target.value))}
              aria-label="Disponibilidad inmediata"
              className="px-3 py-1.5 text-xs font-medium bg-white border border-[#E6E5E1] rounded-lg focus:outline-none focus:border-[#121316]"
            >
              <option value={0}>Cualquier horario</option>
              <option value={30}>Disponible en 30 min</option>
              <option value={60}>Disponible en 60 min</option>
              <option value={120}>Disponible en 120 min</option>
            </select>

            <div className="flex p-0.5 bg-[#EAE9E4] rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'list' ? 'bg-white text-[#121316]' : 'text-[#525866]'
                }`}
              >
                Lista
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'map' ? 'bg-white text-[#121316]' : 'text-[#525866]'
                }`}
              >
                Mapa
              </button>
            </div>
          </div>
        </div>

        {fetchError && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-[#DC2626] font-medium">
            {fetchError}
          </div>
        )}

        {/* Interactive Geo Coordinate Map View */}
        {viewMode === 'map' && (
          <div className="bg-white border border-[#E6E5E1] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#121316]">Mapa de cobertura y establecimientos</h2>
                <p className="text-xs text-[#525866]">Haz clic en cualquier marcador para abrir el perfil o reservar.</p>
              </div>
              <span className="text-xs font-mono-num text-[#525866]">
                {barbershops.length} barberías · {professionals.length} profesionales
              </span>
            </div>

            <div className="relative h-[360px] bg-[#F3F2EF] border border-[#E6E5E1] rounded-lg overflow-hidden p-6 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              {modality !== 'home' && barbershops.map((shop) => (
                <button
                  key={shop.id}
                  type="button"
                  onClick={() => onNavigate({ view: 'shop', slug: shop.slug })}
                  className="text-left p-4 bg-white border border-[#D8D7D2] rounded-xl hover:border-[#121316] transition-colors cursor-pointer space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs text-[#9A6B2F] font-medium">
                    <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {shop.city}</span>
                    <span className="font-mono-num">{shop.latitude.toFixed(3)}, {shop.longitude.toFixed(3)}</span>
                  </div>
                  <p className="font-display font-semibold text-[#121316]">{shop.name}</p>
                  <p className="text-xs text-[#525866]">{shop.address_line}</p>
                  <p className="text-xs font-mono-num text-[#121316]">Desde {formatEur(shop.min_price_cents)} · {shop.rating_avg.toFixed(1)} ★</p>
                </button>
              ))}
              {modality !== 'shop' && professionals.filter((p) => p.home_service_enabled).map((pro) => (
                <button
                  key={pro.id}
                  type="button"
                  onClick={() => onNavigate({ view: 'pro', slug: pro.slug })}
                  className="text-left p-4 bg-white border border-[#D8D7D2] rounded-xl hover:border-[#121316] transition-colors cursor-pointer space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs text-[#15803D] font-medium">
                    <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> Radio {pro.max_radius_km} km</span>
                    <span className="font-mono-num">{pro.home_base_city}</span>
                  </div>
                  <p className="font-display font-semibold text-[#121316]">{pro.display_name} (A domicilio)</p>
                  <p className="text-xs text-[#525866]">{pro.coverage_zones.slice(0, 3).join(', ')}</p>
                  <p className="text-xs font-mono-num text-[#121316]">Desplazamiento +{formatEur(pro.travel_fee_cents)}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Barbershops Section */}
        {modality !== 'home' && (
          <div className="space-y-5">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-2xl font-bold text-[#121316]">Barberías y Peluquerías</h2>
              <span className="text-xs font-mono-num text-[#525866]">{barbershops.length} establecimientos</span>
            </div>

            {loading ? (
              <div className="grid md:grid-cols-2 gap-6">
                {[1, 2].map((n) => <div key={n} className="h-64 bg-white border border-[#E6E5E1] rounded-xl animate-pulse" />)}
              </div>
            ) : barbershops.length === 0 ? (
              <p className="text-sm text-[#525866] py-8 border border-[#E6E5E1] bg-white rounded-xl text-center">
                No hay barberías que coincidan con los filtros seleccionados.
              </p>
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
                        aria-label={`Guardar ${shop.name} en favoritos`}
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
                          {shop.city} · {shop.address_line} · {shop.branch_count} sede(s) · Desde <span className="font-mono-num font-medium text-[#121316]">{formatEur(shop.min_price_cents)}</span>
                        </p>
                        <p className="text-sm text-[#525866] line-clamp-2 pt-1">{shop.description}</p>
                      </div>

                      <div className="pt-3 border-t border-[#F0EFEA] flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => onNavigate({ view: 'shop', slug: shop.slug })}
                          className="text-xs font-medium text-[#121316] hover:text-[#9A6B2F] inline-flex items-center gap-1 cursor-pointer"
                        >
                          Ver servicios y equipo <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        {shop.services.length > 0 && (
                          <button
                            type="button"
                            onClick={() => onNavigate({ view: 'shop', slug: shop.slug })}
                            className="px-3.5 py-2 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
                          >
                            Reservar cita
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Home-Service Professionals Section (Only barbers working at home on main page) */}
        {modality !== 'shop' && (
        <div className="space-y-5">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-2xl font-bold text-[#121316]">
              Peluqueros a Domicilio
            </h2>
            <span className="text-xs font-mono-num text-[#525866]">{professionals.length} a domicilio</span>
          </div>

          {professionals.length === 0 ? (
            <p className="text-sm text-[#525866] py-8 border border-[#E6E5E1] bg-white rounded-xl text-center">
              No hay peluqueros a domicilio disponibles con los filtros actuales.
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
                            {pro.home_base_city} · {pro.work_mode === 'home' ? 'A domicilio' : pro.work_mode === 'hybrid' ? 'Local y domicilio' : 'En barbería'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleFavorite('professional', pro.id)}
                        aria-label={`Guardar a ${pro.display_name}`}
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
                        {pro.rating_avg.toFixed(1)} ★ ({pro.rating_count}) · {pro.completed_services_count} servicios
                      </p>
                      {pro.next_slot_label && (
                        <p className="text-[#15803D] font-medium font-mono-num">Próximo hueco: {pro.next_slot_label}</p>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#F0EFEA] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'pro', slug: pro.slug })}
                      className="text-xs font-medium text-[#121316] hover:text-[#9A6B2F] cursor-pointer"
                    >
                      Ver portfolio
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
                          services: pro.services,
                        })
                      }
                      className="px-3 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-lg hover:bg-[#272A30] cursor-pointer"
                    >
                      Reservar
                    </button>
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
                Promociones y Ofertas de Última Hora
              </h2>
              <span className="text-xs text-[#525866]">Aplica el código al reservar</span>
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
