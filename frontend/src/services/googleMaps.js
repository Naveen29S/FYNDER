const GMAPS_STORAGE_KEY = "fynder-gmaps-key";

/**
 * Resolve API base URL for backend Google Maps REST proxy calls.
 */
function getApiBaseUrl() {
  if (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_BASE_URL) {
    return String(import.meta.env.VITE_API_BASE_URL).replace(/\/$/, "");
  }
  return "http://127.0.0.1:8001/api/v1";
}

/**
 * Resolve Google Maps API key from Vite env or local override.
 * @returns {string}
 */
export function getGoogleMapsApiKey() {
  const envKey =
    typeof import.meta !== "undefined" && import.meta.env
      ? String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim()
      : "";
  if (envKey) return envKey;

  if (typeof window !== "undefined") {
    try {
      return String(window.localStorage.getItem(GMAPS_STORAGE_KEY) || "").trim();
    } catch {
      return "";
    }
  }
  return "";
}

/**
 * Check whether a Google Maps API key is configured for Embeds.
 * @returns {boolean}
 */
export function hasGoogleMapsApiKey() {
  return getGoogleMapsApiKey().length > 0;
}

/**
 * Save or clear a local Google Maps API key override.
 * @param {string} key
 */
export function setGoogleMapsApiKeyOverride(key) {
  if (typeof window === "undefined") return;
  try {
    const clean = String(key || "").trim();
    if (clean) {
      window.localStorage.setItem(GMAPS_STORAGE_KEY, clean);
    } else {
      window.localStorage.removeItem(GMAPS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Build a permanent Google Maps Embed URL (uses Embed API v1 when key is set,
 * or standard Google Maps embed URL out of the box with no key prompt).
 * @param {{ query?: string, lat?: number, lng?: number, zoom?: number }} opts
 * @returns {string}
 */
export function buildGoogleMapsEmbedUrl({ query, lat, lng, zoom = 14 } = {}) {
  const key = getGoogleMapsApiKey();
  const cleanQuery = String(query || "").trim();

  if (key) {
    if (cleanQuery) {
      return `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(
        key
      )}&q=${encodeURIComponent(cleanQuery)}&zoom=${zoom}`;
    }
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return `https://www.google.com/maps/embed/v1/view?key=${encodeURIComponent(
        key
      )}&center=${lat},${lng}&zoom=${zoom}`;
    }
    return `https://www.google.com/maps/embed/v1/view?key=${encodeURIComponent(
      key
    )}&center=13.0827,80.2707&zoom=12`;
  }

  const target = cleanQuery
    ? encodeURIComponent(cleanQuery)
    : Number.isFinite(lat) && Number.isFinite(lng)
      ? `${lat},${lng}`
      : "13.0827,80.2707";
  return `https://maps.google.com/maps?q=${target}&z=${zoom}&output=embed`;
}

/**
 * Search places via FYNDER backend Google Places REST proxy.
 * @param {string} query
 * @returns {Promise<{ configured: boolean, results: Array }>}
 */
export async function searchGooglePlaces(query) {
  const trimmed = String(query || "").trim();
  if (trimmed.length < 2) return { configured: false, results: [] };

  try {
    const res = await fetch(
      `${getApiBaseUrl()}/maps/search?q=${encodeURIComponent(trimmed)}`,
      { headers: { Accept: "application/json" } }
    );
    if (!res.ok) return { configured: false, results: [] };
    return await res.json();
  } catch {
    return { configured: false, results: [] };
  }
}

/**
 * Reverse geocode coordinates via FYNDER backend Google Geocoding REST proxy.
 * @param {number} lat
 * @param {number} lng
 * @returns {Promise<string>}
 */
export async function reverseGeocodeCoords(lat, lng) {
  const fallback = `Pinned Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  try {
    const res = await fetch(
      `${getApiBaseUrl()}/maps/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
      { headers: { Accept: "application/json" } }
    );
    if (!res.ok) return fallback;
    const data = await res.json();
    return data?.address || fallback;
  } catch {
    return fallback;
  }
}
