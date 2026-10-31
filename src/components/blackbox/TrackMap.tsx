import { useEffect, useRef, useMemo, useState } from "react";
import type { Frame } from "@/lib/telemetry";

// Leaflet touches `window` at module-evaluation time, so we must load it
// lazily (client-only). Import the CSS via a <link> injected once instead.
let leafletCssInjected = false;
function injectLeafletCss() {
  if (leafletCssInjected || typeof document === "undefined") return;
  leafletCssInjected = true;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
  document.head.appendChild(link);
}

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function validGpsFrame(frame: Frame) {
  return frame.gpsFix === true && Number.isFinite(frame.lat) && Number.isFinite(frame.lon) &&
    frame.lat >= -90 && frame.lat <= 90 && frame.lon >= -180 && frame.lon <= 180;
}

export function TrackMap({ frames, source = "" }: { frames: Frame[]; source?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [tilesUnavailable, setTilesUnavailable] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const polylineRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const routeGlowRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dotRef = useRef<any>(null);
  const lastSourceRef = useRef<string | null>(null);
  const centeredOnFixRef = useRef(false);

  const latlngs = useMemo<[number, number][]>(
    () => frames.filter(validGpsFrame).map((f) => [f.lat, f.lon]),
    [frames],
  );

  const last = frames[frames.length - 1];
  const lastFix = useMemo(() => [...frames].reverse().find(validGpsFrame), [frames]);
  const hasSource = Boolean(source && !source.startsWith("No source connected"));
  const isSimulatedGps = !hasSource && latlngs.length > 0;
  const isLiveGps = hasSource && /live ecu stream|obd-ii adapter/i.test(source);
  const gpsStatus = latlngs.length === 0
    ? hasSource ? "WAITING FOR GPS FIX" : "GPS STANDBY"
    : isSimulatedGps ? "SIMULATED GPS" : isLiveGps ? "LIVE GPS FIX" : "RECORDED GPS";
  const route = useMemo(() => {
    if (latlngs.length === 0) return { path: "", last: [50, 52] as [number, number] };
    const lats = latlngs.map(([lat]) => lat);
    const lons = latlngs.map(([, lon]) => lon);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);
    const latRange = maxLat - minLat;
    const lonRange = maxLon - minLon;
    const points = latlngs.map(([lat, lon]) => [
      lonRange ? 8 + ((lon - minLon) / lonRange) * 84 : 50,
      latRange ? 88 - ((lat - minLat) / latRange) * 76 : 52,
    ] as [number, number]);
    return {
      path: points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" "),
      last: points[points.length - 1]!,
    };
  }, [latlngs]);

  // ── Initialize map once (client-only) ─────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!containerRef.current) return;
    let disposed = false;
    let tileFailureTimer: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    injectLeafletCss();

    // Dynamic import avoids SSR evaluation of `window`
    import("leaflet").then((L) => {
      if (disposed || !containerRef.current) return;

      // Clean up any stale leaflet ID on container before initializing
      if ((containerRef.current as any)._leaflet_id) {
        delete (containerRef.current as any)._leaflet_id;
      }

      // Fix bundler-broken default marker icons
      // @ts-expect-error – _getIconUrl exists at runtime
      delete L.Icon.Default.prototype._getIconUrl;
      L.Icon.Default.mergeOptions({
        iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
        iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
        shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
      });

      const center: [number, number] =
        latlngs.length > 0 ? latlngs[latlngs.length - 1]! : [20, 0];

      const map = L.map(containerRef.current!, {
        center,
        zoom: latlngs.length > 0 ? 15 : 2,
        zoomControl: true,
        attributionControl: true,
      });

      if (disposed) {
        map.remove();
        return;
      }

      const tileLayer = L.tileLayer(TILE_URL, {
        attribution: TILE_ATTR,
        maxZoom: 19,
      }).addTo(map);
      tileLayer.on("tileerror", () => {
        if (tileFailureTimer === null) {
          tileFailureTimer = window.setTimeout(() => setTilesUnavailable(true), 700);
        }
      });
      tileLayer.on("tileload", () => {
        if (tileFailureTimer !== null) window.clearTimeout(tileFailureTimer);
        tileFailureTimer = null;
        setTilesUnavailable(false);
      });

      const glow = L.polyline(latlngs.length > 0 ? latlngs : [], {
        color: "#d9fb72",
        weight: 12,
        opacity: 0.2,
        lineJoin: "round",
        lineCap: "round",
        interactive: false,
      }).addTo(map);
      const polyline = L.polyline(latlngs.length > 0 ? latlngs : [], {
        color: "#e1ff91",
        weight: 3,
        opacity: 0.98,
        lineJoin: "round",
        lineCap: "round",
        dashArray: "1 7",
        className: "trackmap-route-live",
      }).addTo(map);

      const dot = L.marker(center, {
        icon: L.divIcon({
          className: "trackmap-marker-root",
          html: '<span class="trackmap-vehicle-marker"><i class="trackmap-vehicle-pulse"></i><i class="trackmap-vehicle-arrow"></i></span>',
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
        keyboard: false,
        interactive: false,
      });
      if (latlngs.length > 0) dot.addTo(map);

      mapRef.current = map;
      polylineRef.current = polyline;
      routeGlowRef.current = glow;
      dotRef.current = dot;
      setMapReady(true);
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => map.invalidateSize({ pan: false }));
        resizeObserver.observe(containerRef.current!);
      }
      window.requestAnimationFrame(() => { if (!disposed) map.invalidateSize({ pan: false }); });
    });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      if (tileFailureTimer !== null) window.clearTimeout(tileFailureTimer);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        polylineRef.current = null;
          routeGlowRef.current = null;
        dotRef.current = null;
      }
      if (containerRef.current && (containerRef.current as any)._leaflet_id) {
        delete (containerRef.current as any)._leaflet_id;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Live update: polyline + dot ────────────────────────────────────
  useEffect(() => {
    if (!mapReady || !mapRef.current || !polylineRef.current || !routeGlowRef.current || !dotRef.current) return;
    polylineRef.current.setLatLngs(latlngs);
    routeGlowRef.current.setLatLngs(latlngs);

    const sourceChanged = lastSourceRef.current !== source;
    lastSourceRef.current = source;
    if (latlngs.length === 0) {
      if (mapRef.current.hasLayer(dotRef.current)) mapRef.current.removeLayer(dotRef.current);
      if (sourceChanged || centeredOnFixRef.current) {
        mapRef.current.setView([20, 0], 2, { animate: true, duration: 0.6 });
        centeredOnFixRef.current = false;
      }
      return;
    }

    const latest = latlngs[latlngs.length - 1]!;
    if (!mapRef.current.hasLayer(dotRef.current)) dotRef.current.addTo(mapRef.current);
    dotRef.current.setLatLng(latest);
    const arrow = dotRef.current.getElement()?.querySelector(".trackmap-vehicle-arrow") as HTMLElement | null;
    if (arrow && lastFix) arrow.style.transform = `rotate(${lastFix.heading}deg)`;

    // Center on the first actual fix; then follow only when it leaves the view.
    if (!centeredOnFixRef.current || sourceChanged) {
      mapRef.current.setView(latest, 15, { animate: true, duration: 0.65 });
      centeredOnFixRef.current = true;
    } else if (!mapRef.current.getBounds().contains(latest)) {
      mapRef.current.panTo(latest, { animate: true, duration: 0.5 });
    }
  }, [mapReady, latlngs, last, lastFix, source]);

  const trailStats = useMemo(() => {
    if (latlngs.length < 2) return null;
    let distanceKm = 0;
    for (let i = 1; i < latlngs.length; i++) {
      const [lat1, lon1] = latlngs[i - 1]!;
      const [lat2, lon2] = latlngs[i]!;
      const toRad = (n: number) => n * Math.PI / 180;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      distanceKm += 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
    return { distanceKm };
  }, [latlngs]);

  return (
    <div className="panel trackmap-card flex flex-col p-4">
      {/* Header */}
      <div className="mb-3 flex items-baseline justify-between">
        <span className="label-xs">GPS · Live Map</span>
        <span className={`trackmap-coordinate-readout ${lastFix ? "has-fix" : "no-fix"}`}>
          {lastFix
            ? `${Math.abs(lastFix.lat).toFixed(5)}°${lastFix.lat < 0 ? "S" : "N"}  ${Math.abs(lastFix.lon).toFixed(5)}°${lastFix.lon < 0 ? "W" : "E"}`
            : "GPS FIX UNAVAILABLE"}
        </span>
      </div>

      {/* Leaflet map */}
      <div
        ref={containerRef}
        className="trackmap-canvas relative h-56 w-full overflow-hidden rounded-lg border border-border/40"
        style={{ minHeight: 224, zIndex: 0 }}
      >
        <div className={`trackmap-live-chip ${latlngs.length ? "is-live" : ""}`}><i />{gpsStatus}</div>
        <div className="trackmap-crosshair" aria-hidden="true" />
        {latlngs.length === 0 && <div className="trackmap-no-fix"><strong>NO GPS FIX</strong><span>Connect the vehicle or load a GPS log</span></div>}
        <div className="trackmap-corner-readout"><span>HDG</span>{lastFix ? `${lastFix.heading.toFixed(0)}°` : "--°"}<b /> <span>SPD</span>{hasSource && last ? `${last.speed.toFixed(0)}` : "--"}</div>
        {tilesUnavailable && (
          <div className="trackmap-fallback" role="img" aria-label="Local GPS route preview">
            <div className="trackmap-fallback-heading"><span>GPS ROUTE PREVIEW</span><i>LIVE TRACE</i></div>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {route.path && <path className="trackmap-route-line" d={route.path} />}
              {latlngs.length > 0 && <circle className="trackmap-route-point" cx={route.last[0]} cy={route.last[1]} r="2.7" />}
            </svg>
            <span className="trackmap-fallback-footer">{latlngs.length ? `${latlngs.length} GPS FIXES` : "AWAITING GPS FIX"}</span>
          </div>
        )}
      </div>

      {/* Footer stats */}
      <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-muted-foreground">
        <span><i className="trackmap-footer-dot" />HDG {lastFix ? lastFix.heading.toFixed(0) : "--"}°</span>
        <span><i className="trackmap-footer-signal" />{latlngs.length ? isLiveGps ? "LIVE FIX" : isSimulatedGps ? "SIM GPS" : "GPS FIX" : "NO FIX"}</span>
        <span>TRAIL {trailStats ? `${trailStats.distanceKm.toFixed(2)} km` : "--"}</span>
      </div>
    </div>
  );
}
