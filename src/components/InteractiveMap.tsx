import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, LocateFixed } from 'lucide-react';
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
  searchRadiusKm?: number;
  heightClassName?: string;
  defaultZoom?: number;
  selectedId?: string | null;
  onSelectMarker?: (item: MapMarkerItem) => void;
  onOpenDetail?: (item: MapMarkerItem) => void;
  onPickLocation?: (lat: number, lng: number) => void;
  showCoverageCircles?: boolean;
  emptyLabel?: string;
}

type TileSourceKey = 'carto' | 'carto_light' | 'carto_dark' | 'osm' | 'topo';

const TILE_SOURCES: Record<
  TileSourceKey,
  { label: string; url: string; attribution: string; maxZoom: number }
> = {
  carto: {
    label: 'CARTO Voyager',
    url: '/api/v1/maps/tiles/voyager/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 20,
  },
  carto_light: {
    label: 'CARTO Claro',
    url: '/api/v1/maps/tiles/light_all/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 20,
  },
  carto_dark: {
    label: 'CARTO Oscuro',
    url: '/api/v1/maps/tiles/dark_all/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 20,
  },
  osm: {
    label: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  topo: {
    label: 'OpenTopoMap',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; OpenTopoMap (CC-BY-SA)',
    maxZoom: 17,
  },
};

const SPAIN_CENTER: [number, number] = [40.4168, -3.7038];

function createPinIcon(kind: MapMarkerItem['kind'], selected: boolean): L.DivIcon {
  const isPro = kind === 'pro';
  const bg = isPro ? '#15803D' : '#121316';
  const border = selected ? '#D97706' : isPro ? '#14532D' : '#9A6B2F';
  const dotColor = isPro ? '#FFFFFF' : '#F6E3BA';
  const size = selected ? 34 : 28;

  return L.divIcon({
    className: 'mybarber-map-pin',
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -size + 4],
    html: `<div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;border-radius:9999px 9999px 9999px 2px;transform:rotate(-45deg);background:${bg};border:2.5px solid ${border};box-shadow:0 4px 12px rgba(0,0,0,0.28);"><span style="width:${selected ? 10 : 8}px;height:${selected ? 10 : 8}px;border-radius:9999px;background:${dotColor};transform:rotate(45deg);display:block;"></span></div>`,
  });
}

function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'mybarber-user-pin',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -10],
    html: `<div style="width:22px;height:22px;border-radius:9999px;background:rgba(37,99,235,0.22);display:flex;align-items:center;justify-content:center;"><div style="width:12px;height:12px;border-radius:9999px;background:#2563EB;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div></div>`,
  });
}

function buildPopupElement(
  item: MapMarkerItem,
  onOpenDetail?: (item: MapMarkerItem) => void
): HTMLElement {
  const root = document.createElement('div');
  root.style.minWidth = '210px';
  root.style.maxWidth = '265px';
  root.style.fontFamily = 'var(--font-sans), system-ui, sans-serif';
  root.style.color = '#121316';

  const badge = document.createElement('p');
  badge.style.margin = '0 0 2px 0';
  badge.style.fontSize = '10px';
  badge.style.fontWeight = '700';
  badge.style.textTransform = 'uppercase';
  badge.style.letterSpacing = '0.04em';
  badge.style.color = item.kind === 'pro' ? '#15803D' : '#9A6B2F';
  badge.textContent =
    item.kind === 'pro'
      ? `Barbero a domicilio${item.radiusKm ? ` · Radio ${item.radiusKm} km` : ''}`
      : item.kind === 'branch'
      ? 'Sede'
      : 'Barbería';
  root.appendChild(badge);

  const title = document.createElement('p');
  title.style.margin = '0 0 2px 0';
  title.style.fontSize = '14px';
  title.style.fontWeight = '700';
  title.style.lineHeight = '1.25';
  title.textContent = item.title;
  root.appendChild(title);

  if (item.subtitle) {
    const sub = document.createElement('p');
    sub.style.margin = '0 0 8px 0';
    sub.style.fontSize = '12px';
    sub.style.color = '#525866';
    sub.textContent = item.subtitle;
    root.appendChild(sub);
  }

  const metrics = document.createElement('div');
  metrics.style.display = 'flex';
  metrics.style.flexWrap = 'wrap';
  metrics.style.gap = '6px 10px';
  metrics.style.fontSize = '12px';
  metrics.style.marginBottom = '10px';

  if (typeof item.ratingAvg === 'number') {
    const ratingSpan = document.createElement('span');
    ratingSpan.style.fontWeight = '600';
    ratingSpan.textContent = `★ ${item.ratingAvg.toFixed(1)}${
      typeof item.ratingCount === 'number' ? ` (${item.ratingCount})` : ''
    }`;
    metrics.appendChild(ratingSpan);
  }
  if (typeof item.priceCents === 'number') {
    const priceSpan = document.createElement('span');
    priceSpan.textContent = `Desde ${formatEur(item.priceCents)}`;
    metrics.appendChild(priceSpan);
  }
  if (typeof item.travelFeeCents === 'number' && item.kind === 'pro') {
    const travelSpan = document.createElement('span');
    travelSpan.textContent = `Despl. +${formatEur(item.travelFeeCents)}`;
    metrics.appendChild(travelSpan);
  }
  if (typeof item.distanceKm === 'number') {
    const distSpan = document.createElement('span');
    distSpan.style.color = '#15803D';
    distSpan.style.fontWeight = '700';
    distSpan.textContent = `a ${item.distanceKm.toFixed(1)} km`;
    metrics.appendChild(distSpan);
  }
  root.appendChild(metrics);

  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.flexWrap = 'wrap';
  actions.style.gap = '6px';

  if (onOpenDetail && item.slug) {
    const detailBtn = document.createElement('button');
    detailBtn.type = 'button';
    detailBtn.textContent = 'Ver perfil';
    detailBtn.style.padding = '6px 10px';
    detailBtn.style.borderRadius = '6px';
    detailBtn.style.border = 'none';
    detailBtn.style.background = '#121316';
    detailBtn.style.color = '#FFFFFF';
    detailBtn.style.fontSize = '12px';
    detailBtn.style.fontWeight = '600';
    detailBtn.style.cursor = 'pointer';
    detailBtn.addEventListener('click', () => onOpenDetail(item));
    actions.appendChild(detailBtn);
  }

  const dirLink = document.createElement('a');
  dirLink.href = `https://www.openstreetmap.org/directions?to=${encodeURIComponent(`${item.lat},${item.lng}`)}`;
  dirLink.target = '_blank';
  dirLink.rel = 'noopener noreferrer';
  dirLink.textContent = 'Cómo llegar';
  dirLink.style.padding = '5px 9px';
  dirLink.style.borderRadius = '6px';
  dirLink.style.border = '1px solid #D8D7D2';
  dirLink.style.color = '#121316';
  dirLink.style.textDecoration = 'none';
  dirLink.style.fontSize = '12px';
  dirLink.style.fontWeight = '500';
  actions.appendChild(dirLink);

  const waUrl = formatWhatsAppUrl(
    item.phone,
    `Hola ${item.title}, te contacto desde mybarber.es.`
  );
  if (waUrl) {
    const waLink = document.createElement('a');
    waLink.href = waUrl;
    waLink.target = '_blank';
    waLink.rel = 'noopener noreferrer';
    waLink.textContent = 'WhatsApp';
    waLink.style.padding = '5px 9px';
    waLink.style.borderRadius = '6px';
    waLink.style.background = '#15803D';
    waLink.style.color = '#FFFFFF';
    waLink.style.textDecoration = 'none';
    waLink.style.fontSize = '12px';
    waLink.style.fontWeight = '600';
    actions.appendChild(waLink);
  }

  const telHref = formatTelHref(item.phone);
  if (telHref) {
    const telLink = document.createElement('a');
    telLink.href = telHref;
    telLink.textContent = 'Llamar';
    telLink.style.padding = '5px 9px';
    telLink.style.borderRadius = '6px';
    telLink.style.border = '1px solid #D8D7D2';
    telLink.style.color = '#121316';
    telLink.style.textDecoration = 'none';
    telLink.style.fontSize = '12px';
    telLink.style.fontWeight = '500';
    actions.appendChild(telLink);
  }

  root.appendChild(actions);
  return root;
}

export function InteractiveMap({
  markers,
  userLocation,
  searchRadiusKm = 0,
  heightClassName = 'h-[440px] sm:h-[500px]',
  defaultZoom = 14,
  selectedId: controlledSelectedId,
  onSelectMarker,
  onOpenDetail,
  onPickLocation,
  showCoverageCircles = true,
  emptyLabel,
}: InteractiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Record<string, L.Marker>>({});
  const [tileSource, setTileSource] = useState<TileSourceKey>('carto');
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);

  const onSelectMarkerRef = useRef(onSelectMarker);
  const onOpenDetailRef = useRef(onOpenDetail);
  const onPickLocationRef = useRef(onPickLocation);
  onSelectMarkerRef.current = onSelectMarker;
  onOpenDetailRef.current = onOpenDetail;
  onPickLocationRef.current = onPickLocation;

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

  const allPoints = useMemo(() => {
    const pts: Array<[number, number]> = validMarkers.map((m) => [m.lat, m.lng]);
    if (userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)) {
      pts.push([userLocation.lat, userLocation.lng]);
    }
    return pts;
  }, [validMarkers, userLocation]);

  const boundsKey = useMemo(
    () =>
      `${allPoints.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('|')}|r:${searchRadiusKm}`,
    [allPoints, searchRadiusKm]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: SPAIN_CENTER,
      zoom: 6,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    const overlayGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    overlayGroupRef.current = overlayGroup;

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (onPickLocationRef.current) {
        onPickLocationRef.current(
          Number(ev.latlng.lat.toFixed(6)),
          Number(ev.latlng.lng.toFixed(6))
        );
      } else {
        setInternalSelectedId(null);
      }
    });

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      overlayGroupRef.current = null;
      markersByIdRef.current = {};
    };
  }, []);

  // Switch open-source tile provider cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const src = TILE_SOURCES[tileSource];
    const layer = L.tileLayer(src.url, {
      attribution: src.attribution,
      maxZoom: src.maxZoom,
    }).addTo(map);
    tileLayerRef.current = layer;
  }, [tileSource]);

  // Render markers, coverage circles, user GPS pin & search radius circle
  useEffect(() => {
    const map = mapRef.current;
    const group = overlayGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markersByIdRef.current = {};

    if (userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)) {
      if (searchRadiusKm > 0) {
        L.circle([userLocation.lat, userLocation.lng], {
          radius: searchRadiusKm * 1000,
          color: '#2563EB',
          weight: 1.5,
          dashArray: '6 4',
          fillColor: '#2563EB',
          fillOpacity: 0.06,
          interactive: false,
        }).addTo(group);
      }
      const uMarker = L.marker([userLocation.lat, userLocation.lng], {
        icon: createUserLocationIcon(),
        zIndexOffset: 500,
      }).addTo(group);
      uMarker.bindPopup('<strong>Tu ubicación actual</strong>');
    }

    if (showCoverageCircles) {
      for (const item of validMarkers) {
        if (item.kind === 'pro' && typeof item.radiusKm === 'number' && item.radiusKm > 0) {
          const highlighted = activeId === item.id;
          L.circle([item.lat, item.lng], {
            radius: item.radiusKm * 1000,
            color: highlighted ? '#15803D' : '#9A6B2F',
            opacity: highlighted ? 0.8 : 0.45,
            weight: highlighted ? 2 : 1.25,
            fillColor: highlighted ? '#15803D' : '#9A6B2F',
            fillOpacity: highlighted ? 0.14 : 0.06,
            interactive: false,
          }).addTo(group);
        }
      }
    }

    for (const item of validMarkers) {
      const isSelected = activeId === item.id;
      const marker = L.marker([item.lat, item.lng], {
        icon: createPinIcon(item.kind, isSelected),
        zIndexOffset: isSelected ? 400 : item.kind === 'pro' ? 200 : 300,
      }).addTo(group);

      marker.bindPopup(() => buildPopupElement(item, onOpenDetailRef.current), {
        maxWidth: 280,
      });

      marker.on('click', () => {
        setInternalSelectedId(item.id);
        onSelectMarkerRef.current?.(item);
      });

      markersByIdRef.current[item.id] = marker;
    }

    if (activeId && markersByIdRef.current[activeId]) {
      markersByIdRef.current[activeId].openPopup();
    }
  }, [validMarkers, userLocation, searchRadiusKm, showCoverageCircles, activeId]);

  // Fit viewport cleanly when markers or GPS location change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (allPoints.length === 0) {
      map.setView(SPAIN_CENTER, 6);
      return;
    }
    if (allPoints.length === 1) {
      map.setView(allPoints[0], defaultZoom);
      return;
    }
    const bounds = L.latLngBounds(allPoints);
    map.fitBounds(bounds, { padding: [46, 46], maxZoom: 15 });
  }, [boundsKey, defaultZoom, allPoints]);

  const centerOnUser = () => {
    const map = mapRef.current;
    if (!map || !userLocation) return;
    const zoom = searchRadiusKm > 0 && searchRadiusKm <= 10 ? 12 : searchRadiusKm > 10 ? 11 : 13;
    map.setView([userLocation.lat, userLocation.lng], zoom, { animate: true });
  };

  return (
    <div className={`relative w-full ${heightClassName} rounded-xl overflow-hidden border border-[#E6E5E1] bg-[#EAE9E4]`}>
      <div ref={containerRef} className="w-full h-full z-0" />

      {/* Open-Source Tile Source Switcher + Center GPS */}
      <div className="absolute top-3 right-3 z-[400] flex flex-wrap items-center gap-1.5">
        {userLocation && (
          <button
            type="button"
            onClick={centerOnUser}
            title="Centrar en mi ubicación"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white/95 backdrop-blur border border-[#D8D7D2] rounded-lg shadow-sm text-[11px] font-medium text-[#2563EB] hover:border-[#2563EB] cursor-pointer"
          >
            <LocateFixed className="w-3.5 h-3.5" /> Mi GPS
          </button>
        )}
        <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white/95 backdrop-blur border border-[#D8D7D2] rounded-lg shadow-sm text-[11px] font-medium text-[#121316]">
          <Layers className="w-3.5 h-3.5 text-[#9A6B2F]" />
          <select
            value={tileSource}
            onChange={(e) => setTileSource(e.target.value as TileSourceKey)}
            aria-label="Fuente del mapa Open Source"
            className="bg-transparent focus:outline-none cursor-pointer"
          >
            {(Object.keys(TILE_SOURCES) as TileSourceKey[]).map((key) => (
              <option key={key} value={key}>
                {TILE_SOURCES[key].label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {validMarkers.length === 0 && emptyLabel && (
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[400] flex justify-center">
          <div className="px-3.5 py-2 bg-white/95 backdrop-blur border border-[#E6E5E1] rounded-lg shadow-sm text-xs text-[#525866]">
            {emptyLabel}
          </div>
        </div>
      )}
    </div>
  );
}
