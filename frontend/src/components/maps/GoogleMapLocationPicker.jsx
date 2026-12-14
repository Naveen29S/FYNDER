import { useRef, useState } from "react";
import { Crosshair, LocateFixed, MapPin, Minus, Plus, Search } from "lucide-react";
import {
  buildGoogleMapsEmbedUrl,
  reverseGeocodeCoords,
  searchGooglePlaces
} from "../../services/googleMaps";

const DEFAULT_CENTER = { lat: 13.0827, lng: 80.2707 };

export default function GoogleMapLocationPicker({
  label = "Location *",
  value = "",
  onChange,
  placeholder = "Search area, station, or landmark...",
  required = false,
  height = "210px"
}) {
  const [coords, setCoords] = useState(DEFAULT_CENTER);
  const [hasPin, setHasPin] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [pinMode, setPinMode] = useState(false);
  const [dropPinOverlay, setDropPinOverlay] = useState(false);
  const [zoom, setZoom] = useState(14);
  const [latInput, setLatInput] = useState(String(DEFAULT_CENTER.lat));
  const [lngInput, setLngInput] = useState(String(DEFAULT_CENTER.lng));
  const mapContainerRef = useRef(null);
  const longPressTimerRef = useRef(null);

  const embedUrl = buildGoogleMapsEmbedUrl({
    query: hasPin ? undefined : value.trim() || undefined,
    lat: coords.lat,
    lng: coords.lng,
    zoom: hasPin || value.trim() ? zoom : 12
  });

  // Convert a click/tap pixel offset inside the map container into exact Mercator (lat, lng)
  const dropPinAtClientPoint = (clientX, clientY) => {
    const el = mapContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const activeZoom = hasPin || value.trim() ? zoom : 12;
    const scale = 256 * Math.pow(2, activeZoom);
    const sinLat = Math.sin((coords.lat * Math.PI) / 180);
    const worldX = ((coords.lng + 180) / 360) * scale + dx;
    const worldY =
      (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale + dy;

    const newLng = (worldX / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * worldY) / scale;
    const newLat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));

    if (Number.isFinite(newLat) && Number.isFinite(newLng)) {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(25);
      }
      applyExactCoords(
        Math.max(-85, Math.min(85, newLat)),
        Math.max(-180, Math.min(180, newLng))
      );
      setDropPinOverlay(false);
    }
  };

  const applyExactCoords = async (lat, lng) => {
    setCoords({ lat, lng });
    setLatInput(lat.toFixed(6));
    setLngInput(lng.toFixed(6));
    setHasPin(true);
    setResults([]);
    setStatusMsg("");
    const resolved = await reverseGeocodeCoords(lat, lng);
    onChange?.(resolved || `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
  };

  const handleSearch = async () => {
    const q = value.trim();
    if (q.length < 2) return;
    const coordMatch = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lng = Number(coordMatch[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        setSearching(true);
        await applyExactCoords(lat, lng);
        setSearching(false);
        return;
      }
    }
    setSearching(true);
    setStatusMsg("");
    const data = await searchGooglePlaces(q);
    setSearching(false);
    setResults(data.results || []);
    if ((data.results || []).length === 0) {
      setStatusMsg("No matching places found. Try a nearby landmark or Pin Coordinates.");
    }
  };

  const handlePickPlace = (place) => {
    const labelText =
      place.name && place.address && !place.address.startsWith(place.name)
        ? `${place.name}, ${place.address}`
        : place.address || place.name || "";
    setCoords({ lat: place.lat, lng: place.lng });
    setHasPin(true);
    setResults([]);
    setStatusMsg("");
    onChange?.(labelText);
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setStatusMsg("Browser geolocation is unavailable on this device.");
      return;
    }
    setLocating(true);
    setStatusMsg("");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setCoords({ lat, lng });
        setHasPin(true);
        const resolved = await reverseGeocodeCoords(lat, lng);
        onChange?.(resolved);
        setLocating(false);
      },
      () => {
        setStatusMsg("Location permission denied. Type or search a place instead.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-medium text-[var(--text-secondary)]">{label}</label>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPinMode((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              pinMode
                ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
            }`}
          >
            <MapPin className="h-3 w-3" />
            <span>Pin Coordinates</span>
          </button>
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={locating}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-emerald)] transition hover:border-[var(--accent-emerald)] disabled:opacity-50"
          >
            <LocateFixed className="h-3 w-3" />
            <span>{locating ? "Locating..." : "Use My Location"}</span>
          </button>
        </div>
      </div>

      {pinMode && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-2 text-xs">
          <input
            type="number"
            step="any"
            value={latInput}
            onChange={(e) => setLatInput(e.target.value)}
            placeholder="Latitude"
            aria-label="Latitude"
            className="w-28 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <input
            type="number"
            step="any"
            value={lngInput}
            onChange={(e) => setLngInput(e.target.value)}
            placeholder="Longitude"
            aria-label="Longitude"
            className="w-28 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const lat = Number(latInput);
              const lng = Number(lngInput);
              if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                applyExactCoords(lat, lng);
              } else {
                setStatusMsg("Enter valid coordinates (Lat -90..90, Lng -180..180).");
              }
            }}
            className="rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:brightness-105"
          >
            Pin Here
          </button>
        </div>
      )}

      {/* Search / Address Input */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <MapPin className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
          <input
            type="text"
            required={required}
            minLength={2}
            maxLength={200}
            value={value}
            onChange={(e) => {
              onChange?.(e.target.value);
              if (results.length > 0) setResults([]);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSearch();
              }
            }}
            placeholder={placeholder}
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={handleSearch}
          disabled={searching || value.trim().length < 2}
          className="inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)] disabled:opacity-50"
        >
          <Search className="h-3.5 w-3.5" />
          <span>{searching ? "..." : "Search"}</span>
        </button>
      </div>

      {results.length > 0 && (
        <div className="max-h-36 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-1 shadow-sm">
          {results.map((place) => (
            <button
              key={place.place_id || `${place.lat}-${place.lng}`}
              type="button"
              onClick={() => handlePickPlace(place)}
              className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-surface-2)]"
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-emerald)]" />
              <div>
                <div className="font-semibold text-[var(--text-primary)]">{place.name}</div>
                {place.address && <div className="text-[11px] text-[var(--text-muted)]">{place.address}</div>}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Permanent Default Google Maps Embed (<iframe>) with Click / Touch-Hold Pinpoint */}
      <div
        ref={mapContainerRef}
        className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]"
        style={{ height }}
      >
        <iframe
          title="Google Maps Location Picker"
          src={embedUrl}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="h-full w-full border-0"
          allowFullScreen
        />

        {/* Floating Controls: Tap/Hold to Pin + Zoom */}
        <div className="absolute right-2 top-2 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDropPinOverlay((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold shadow-sm backdrop-blur transition ${
              dropPinOverlay
                ? "border-[var(--accent-emerald)] bg-[var(--accent-emerald)] text-white"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface-1)]/95 text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>{dropPinOverlay ? "Tap Map to Pin" : "Drop Pin"}</span>
          </button>
          <div className="flex overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)]/95 shadow-sm backdrop-blur">
            <button
              type="button"
              aria-label="Zoom out map"
              onClick={() => setZoom((z) => Math.max(8, z - 1))}
              className="px-2 py-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)]"
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label="Zoom in map"
              onClick={() => setZoom((z) => Math.min(19, z + 1))}
              className="border-l border-[var(--border-subtle)] px-2 py-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)]"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Click / Touch-Hold Pinpoint Overlay */}
        {dropPinOverlay && (
          <div
            role="button"
            tabIndex={0}
            aria-label="Click or touch and hold to pinpoint coordinate"
            onClick={(e) => dropPinAtClientPoint(e.clientX, e.clientY)}
            onTouchStart={(e) => {
              const touch = e.touches?.[0];
              if (!touch) return;
              longPressTimerRef.current = window.setTimeout(() => {
                dropPinAtClientPoint(touch.clientX, touch.clientY);
              }, 320);
            }}
            onTouchEnd={() => {
              if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            className="absolute inset-0 z-10 flex cursor-crosshair items-end justify-center bg-slate-950/15 p-2"
          >
            <span className="rounded-full bg-slate-950/80 px-3 py-1 text-[11px] font-medium text-white shadow">
              Click (laptop) or Tap &amp; Hold (mobile) anywhere to pinpoint
            </span>
          </div>
        )}
      </div>

      {statusMsg && <p className="text-[11px] text-[var(--accent-gold)]">{statusMsg}</p>}
    </div>
  );
}
