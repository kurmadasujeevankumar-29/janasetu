import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, LocateFixed, ExternalLink } from 'lucide-react';

interface ComplaintLocationMapProps {
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  onPinMove?: (lat: number, lng: number) => void;
  onRequestGps?: () => void;
  loading?: boolean;
}

export const ComplaintLocationMap: React.FC<ComplaintLocationMapProps> = ({
  lat,
  lng,
  accuracyMeters,
  onPinMove,
  onRequestGps,
  loading = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const onPinMoveRef = useRef(onPinMove);

  useEffect(() => {
    onPinMoveRef.current = onPinMove;
  }, [onPinMove]);

  const hasCoords =
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);

  useEffect(() => {
    if (!hasCoords || !containerRef.current) return;

    if (!mapRef.current) {
      const map = L.map(containerRef.current, {
        center: [lat, lng],
        zoom: 16,
        zoomControl: false,
        attributionControl: true,
      });

      L.control.zoom({ position: 'topright' }).addTo(map);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap',
        maxZoom: 19,
      }).addTo(map);

      const pinIcon = L.divIcon({
        className: 'janasetu-map-pin',
        html: `<svg width="30" height="38" viewBox="0 0 30 38" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 3px 6px rgba(0,0,0,0.35));">
          <path d="M15 0C6.716 0 0 6.716 0 15C0 25.5 15 38 15 38C15 38 30 25.5 30 15C30 6.716 23.284 0 15 0Z" fill="#7cb342"/>
          <circle cx="15" cy="14.5" r="5.5" fill="#4f7c1e"/>
        </svg>`,
        iconSize: [30, 38],
        iconAnchor: [15, 38],
      });

      const marker = L.marker([lat, lng], {
        draggable: Boolean(onPinMoveRef.current),
        icon: pinIcon,
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onPinMoveRef.current?.(pos.lat, pos.lng);
      });

      map.on('click', (e: L.LeafletMouseEvent) => {
        if (!onPinMoveRef.current) return;
        marker.setLatLng(e.latlng);
        onPinMoveRef.current(e.latlng.lat, e.latlng.lng);
      });

      const accRadius = accuracyMeters && accuracyMeters > 0 ? Math.min(accuracyMeters, 1500) : 0;
      if (accRadius > 0) {
        circleRef.current = L.circle([lat, lng], {
          radius: accRadius,
          color: '#22d3ee',
          fillColor: '#06b6d4',
          fillOpacity: 0.12,
          weight: 1.5,
        }).addTo(map);
      }

      mapRef.current = map;
      markerRef.current = marker;

      window.setTimeout(() => map.invalidateSize(), 120);
    } else {
      const map = mapRef.current;
      map.setView([lat, lng], Math.max(map.getZoom(), 15), { animate: true });
      markerRef.current?.setLatLng([lat, lng]);

      const accRadius = accuracyMeters && accuracyMeters > 0 ? Math.min(accuracyMeters, 1500) : 0;
      if (accRadius > 0) {
        if (circleRef.current) {
          circleRef.current.setLatLng([lat, lng]);
          circleRef.current.setRadius(accRadius);
        } else {
          circleRef.current = L.circle([lat, lng], {
            radius: accRadius,
            color: '#22d3ee',
            fillColor: '#06b6d4',
            fillOpacity: 0.12,
            weight: 1.5,
          }).addTo(map);
        }
      } else if (circleRef.current) {
        circleRef.current.remove();
        circleRef.current = null;
      }

      window.setTimeout(() => map.invalidateSize(), 80);
    }
  }, [hasCoords, lat, lng, accuracyMeters]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
        circleRef.current = null;
      }
    };
  }, []);

  if (!hasCoords) {
    return (
      <div className="rounded-2xl border border-dashed border-cyan-400/30 bg-slate-950/70 p-6 text-center space-y-2.5">
        <MapPin className="w-7 h-7 text-cyan-400/70 mx-auto" />
        <div className="text-xs font-semibold text-slate-200">
          Live Complaint Location Map
        </div>
        <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
          No GPS coordinates detected yet. Allow browser location access to plot your real position on the map, or enter your address manually above.
        </p>
        {onRequestGps && (
          <button
            type="button"
            onClick={onRequestGps}
            disabled={loading}
            className="mx-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl glow-btn text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            {loading ? 'Detecting Location...' : 'Detect My Location'}
          </button>
        )}
      </div>
    );
  }

  const osmUrl = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(lat)}&mlon=${encodeURIComponent(lng)}#map=17/${encodeURIComponent(lat)}/${encodeURIComponent(lng)}`;

  return (
    <div className="space-y-2.5">
      <div className="px-3.5 py-2.5 rounded-xl bg-slate-950/85 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-mono text-slate-200">
          {lat.toFixed(6)}, {lng.toFixed(6)}{' '}
          <span className="text-slate-400">
            • {accuracyMeters !== null ? `±${Math.round(accuracyMeters)}m` : 'Manual pin'}
          </span>
        </span>
        <a
          href={osmUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-semibold"
        >
          Open Map <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
      <div className="rounded-2xl overflow-hidden border border-cyan-400/25 bg-slate-950">
        <div ref={containerRef} className="w-full h-64 sm:h-72 z-0" />
      </div>
    </div>
  );
};
