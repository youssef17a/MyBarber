import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
} from '@vis.gl/react-google-maps';
import { Navigation, Star, MapPin, MessageCircle, Phone } from 'lucide-react';
import { formatEur, formatTelHref, formatWhatsAppUrl } from '../lib/api';

export interface MapMarkerItem {
  id: string;
  kind: 'shop' | 'pro' | 'branch';
  title: string;
  subtitle?: string;
  city?: string;
  lat: number;
  lng: number;
  ratingAvg?: number;
  ratingCount?: number;
  priceCents?: number;
  travelFeeCents?: number;
  distanceKm?: number | null;
  radiusKm?: number;
  slug?: string;
  phone?: string | null;
}

interface InteractiveMapProps {
  markers: MapMarkerItem[];
  userLocation?: { lat: number; lng: number } | null;
  heightClassName?: string;
  defaultZoom?: number;
  selectedId?: string | null;
  onSelectMarker?: (item: MapMarkerItem) => void;
  onOpenDetail?: (item: MapMarkerItem) => void;
  onPickLocation?: (lat: number, lng: number) => void;
  showCoverageCircles?: boolean;
  emptyLabel?: string;
}

const SPAIN_CENTER = { lat: 40.4168, lng: -3.7038 };

function CoverageCircleOverlay({
  lat,
  lng,
  radiusKm,
  highlighted,
}: {
  lat: number;
  lng: number;
  radiusKm: number;
  highlighted: boolean;
}) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map || !Number.isFinite(lat) || !Number.isFinite(lng) || radiusKm <= 0) {
      return;
    }
    const circle = new google.maps.Circle({
      map,
      center: { lat, lng },
      radius: radiusKm * 1000,
      strokeColor: highlighted ? '#15803D' : '#9A6B2F',
      strokeOpacity: highlighted ? 0.75 : 0.45,
      strokeWeight: highlighted ? 2 : 1.25,
      fillColor: highlighted ? '#15803D' : '#9A6B2F',
      fillOpacity: highlighted ? 0.14 : 0.06,
      clickable: false,
    });
    circleRef.current = circle;
    return () => {
      circle.setMap(null);
      circleRef.current = null;
    };
  }, [map, lat, lng, radiusKm, highlighted]);

  return null;
}

function MapViewportController({
  boundsKey,
  points,
  fallbackZoom,
}: {
  boundsKey: string;
  points: Array<{ lat: number; lng: number }>;
  fallbackZoom: number;
}) {
  const map = useMap();
  const pointsRef = useRef(points);
  pointsRef.current = points;

  useEffect(() => {
    if (!map) return;
    const pts = pointsRef.current;
    if (pts.length === 0) {
      map.panTo(SPAIN_CENTER);
      map.setZoom(6);
      return;
    }
    if (pts.length === 1) {
      map.panTo(pts[0]);
      map.setZoom(fallbackZoom);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const p of pts) {
      bounds.extend(p);
    }
    map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
  }, [map, boundsKey, fallbackZoom]);

  return null;
}

export function InteractiveMap({
  markers,
  userLocation,
  heightClassName = 'h-[440px] sm:h-[500px]',
  defaultZoom = 14,
  selectedId: controlledSelectedId,
  onSelectMarker,
  onOpenDetail,
  onPickLocation,
  showCoverageCircles = true,
  emptyLabel,
}: InteractiveMapProps) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const markerElementsRef = useRef<Record<string, google.maps.marker.AdvancedMarkerElement | null>>({});

  const activeId = controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId;

  const validMarkers = useMemo(
    () =>
      markers.filter(
        (m) =>
          Number.isFinite(m.lat) &&
          Number.isFinite(m.lng) &&
          Math.abs(m.lat) <= 90 &&
          Math.abs(m.lng) <= 180
      ),
    [markers]
  );

  const selectedMarker = useMemo(
    () => validMarkers.find((m) => m.id === activeId) || null,
    [validMarkers, activeId]
  );

  const allPoints = useMemo(() => {
    const pts = validMarkers.map((m) => ({ lat: m.lat, lng: m.lng }));
    if (userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)) {
      pts.push({ lat: userLocation.lat, lng: userLocation.lng });
    }
    return pts;
  }, [validMarkers, userLocation]);

  const boundsKey = useMemo(
    () => allPoints.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|'),
    [allPoints]
  );

  const initialCenter = allPoints[0] || SPAIN_CENTER;
  const initialZoom = allPoints.length === 1 ? defaultZoom : allPoints.length > 1 ? 12 : 6;

  if (!apiKey) {
    return (
      <div
        className={`w-full ${heightClassName} bg-[#F3F2EF] border border-[#E6E5E1] rounded-xl flex flex-col items-center justify-center p-6 text-center space-y-2`}
      >
        <MapPin className="w-6 h-6 text-[#9A6B2F]" />
        <p className="text-sm font-medium text-[#121316]">
          Mapa interactivo pendiente de clave de Google Maps Platform
        </p>
        <p className="text-xs text-[#525866] max-w-md">
          {emptyLabel || 'Configura VITE_GOOGLE_MAPS_API_KEY en el entorno para visualizar el mapa interactivo.'}
        </p>
      </div>
    );
  }

  return (
    <div className={`relative w-full ${heightClassName} rounded-xl overflow-hidden border border-[#E6E5E1] bg-[#EAE9E4]`}>
      <GoogleMap
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        defaultCenter={initialCenter}
        defaultZoom={initialZoom}
        gestureHandling="greedy"
        streetViewControl={false}
        mapTypeControl={false}
        fullscreenControl={true}
        style={{ width: '100%', height: '100%' }}
        onClick={(ev) => {
          if (onPickLocation && ev.detail.latLng) {
            onPickLocation(Number(ev.detail.latLng.lat.toFixed(6)), Number(ev.detail.latLng.lng.toFixed(6)));
          } else {
            setInternalSelectedId(null);
          }
        }}
      >
        <MapViewportController boundsKey={boundsKey} points={allPoints} fallbackZoom={defaultZoom} />

        {/* Coverage circles for home-service pros */}
        {showCoverageCircles &&
          validMarkers
            .filter((m) => m.kind === 'pro' && typeof m.radiusKm === 'number' && m.radiusKm > 0)
            .map((m) => (
              <CoverageCircleOverlay
                key={`circle-${m.id}`}
                lat={m.lat}
                lng={m.lng}
                radiusKm={m.radiusKm!}
                highlighted={activeId === m.id}
              />
            ))}

        {/* User GPS marker */}
        {userLocation && (
          <AdvancedMarker
            position={{ lat: userLocation.lat, lng: userLocation.lng }}
            title="Tu ubicación GPS"
            zIndex={50}
          >
            <div className="flex items-center justify-center w-5 h-5 rounded-full bg-[#2563EB] border-2 border-white shadow-md">
              <div className="w-2 h-2 rounded-full bg-white" />
            </div>
          </AdvancedMarker>
        )}

        {/* Shop / Branch / Pro Markers */}
        {validMarkers.map((item) => {
          const isPro = item.kind === 'pro';
          const isSelected = activeId === item.id;
          return (
            <AdvancedMarker
              key={item.id}
              ref={(el) => {
                markerElementsRef.current[item.id] = el;
              }}
              position={{ lat: item.lat, lng: item.lng }}
              title={item.title}
              zIndex={isSelected ? 40 : isPro ? 20 : 30}
              onClick={() => {
                setInternalSelectedId(item.id);
                onSelectMarker?.(item);
              }}
            >
              <Pin
                background={isPro ? '#15803D' : '#121316'}
                borderColor={isSelected ? '#D97706' : isPro ? '#14532D' : '#9A6B2F'}
                glyphColor={isPro ? '#FFFFFF' : '#F6E3BA'}
                scale={isSelected ? 1.25 : 1.05}
              />
            </AdvancedMarker>
          );
        })}

        {/* Active InfoWindow */}
        {selectedMarker && markerElementsRef.current[selectedMarker.id] && (
          <InfoWindow
            anchor={markerElementsRef.current[selectedMarker.id]}
            maxWidth={270}
            onCloseClick={() => setInternalSelectedId(null)}
          >
            <div className="p-1 space-y-2 text-[#121316] min-w-[205px]">
              <div className="space-y-0.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#9A6B2F]">
                  {selectedMarker.kind === 'pro'
                    ? `Barbero a domicilio${selectedMarker.radiusKm ? ` · Radio ${selectedMarker.radiusKm} km` : ''}`
                    : selectedMarker.kind === 'branch'
                    ? 'Sede'
                    : 'Barbería'}
                </p>
                <p className="font-display font-bold text-sm leading-snug">{selectedMarker.title}</p>
                {selectedMarker.subtitle && <p className="text-xs text-[#525866]">{selectedMarker.subtitle}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-num text-[#121316]">
                {typeof selectedMarker.ratingAvg === 'number' && (
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Star className="w-3.5 h-3.5 fill-[#9A6B2F] text-[#9A6B2F]" />
                    {selectedMarker.ratingAvg.toFixed(1)}
                    {typeof selectedMarker.ratingCount === 'number' ? ` (${selectedMarker.ratingCount})` : ''}
                  </span>
                )}
                {typeof selectedMarker.priceCents === 'number' && (
                  <span>Desde {formatEur(selectedMarker.priceCents)}</span>
                )}
                {typeof selectedMarker.travelFeeCents === 'number' && selectedMarker.kind === 'pro' && (
                  <span>Despl. +{formatEur(selectedMarker.travelFeeCents)}</span>
                )}
                {typeof selectedMarker.distanceKm === 'number' && (
                  <span className="text-[#15803D] font-semibold">a {selectedMarker.distanceKm.toFixed(1)} km</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {onOpenDetail && selectedMarker.slug && (
                  <button
                    type="button"
                    onClick={() => onOpenDetail(selectedMarker)}
                    className="flex-1 px-2.5 py-1.5 bg-[#121316] text-white text-xs font-medium rounded-md hover:bg-[#272A30] cursor-pointer"
                  >
                    Ver perfil
                  </button>
                )}
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${selectedMarker.lat},${selectedMarker.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8D7D2] text-[#121316] text-xs font-medium rounded-md hover:border-[#121316]"
                >
                  <Navigation className="w-3 h-3" /> Cómo llegar
                </a>
                {formatWhatsAppUrl(selectedMarker.phone, `Hola ${selectedMarker.title}, te contacto desde mybarber.es.`) && (
                  <a
                    href={formatWhatsAppUrl(selectedMarker.phone, `Hola ${selectedMarker.title}, te contacto desde mybarber.es.`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#15803D] text-white text-xs font-medium rounded-md hover:bg-[#166534]"
                  >
                    <MessageCircle className="w-3 h-3" /> WhatsApp
                  </a>
                )}
                {formatTelHref(selectedMarker.phone) && (
                  <a
                    href={formatTelHref(selectedMarker.phone)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8D7D2] text-[#121316] text-xs font-medium rounded-md hover:border-[#121316]"
                  >
                    <Phone className="w-3 h-3" /> Llamar
                  </a>
                )}
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {validMarkers.length === 0 && emptyLabel && (
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex justify-center">
          <div className="px-3.5 py-2 bg-white/95 backdrop-blur border border-[#E6E5E1] rounded-lg shadow-sm text-xs text-[#525866]">
            {emptyLabel}
          </div>
        </div>
      )}
    </div>
  );
}
