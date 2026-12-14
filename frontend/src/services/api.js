const RAW_API_BASE = (import.meta.env?.VITE_API_BASE_URL || "/api/v1").replace(/\/+$/, "");
const RAW_WS_BASE = (import.meta.env?.VITE_WS_BASE_URL || "").replace(/\/+$/, "");

function deriveOrigin(base) {
  if (/^https?:\/\//i.test(base)) {
    try {
      return new URL(base).origin;
    } catch {
      return "";
    }
  }
  return "";
}

const API_ORIGIN = deriveOrigin(RAW_API_BASE);

export const CATEGORIES = [
  { id: "phone", label: "Phone / Smartphone" },
  { id: "bag", label: "Bag / Backpack" },
  { id: "wallet", label: "Wallet / ID Card" },
  { id: "laptop", label: "Laptop / MacBook" },
  { id: "keys", label: "Keys / Keyfob" },
  { id: "watch", label: "Watch / Wearable" },
  { id: "tablet", label: "Tablet / iPad" },
  { id: "book", label: "Book / Notebook" },
  { id: "other", label: "Other Item" }
];

export const VENUES = [
  { id: "venue-cmrl-central", name: "Chennai Metro — Central Station", type: "metro" },
  { id: "venue-mas-railway", name: "MGR Chennai Central Railway", type: "railway" },
  { id: "venue-iitm-campus", name: "IIT Madras Campus Helpdesk", type: "campus" },
  { id: "venue-express-ave", name: "Express Avenue Mall Concierge", type: "mall" }
];

export const PERSONA_PRESETS = {
  citizen_ananya: {
    key: "citizen_ananya",
    label: "Citizen — Ananya R.",
    user_id: "usr-citizen-ananya",
    role: "citizen",
    venue_id: null,
    display_alias: "Ananya R."
  },
  citizen_karthik: {
    key: "citizen_karthik",
    label: "Citizen — Karthik M.",
    user_id: "usr-citizen-karthik",
    role: "citizen",
    venue_id: null,
    display_alias: "Karthik M."
  },
  finder_priya: {
    key: "finder_priya",
    label: "Finder — Priya S.",
    user_id: "usr-finder-priya",
    role: "citizen",
    venue_id: null,
    display_alias: "Priya S."
  },
  staff_cmrl: {
    key: "staff_cmrl",
    label: "Venue Staff — CMRL Central",
    user_id: "usr-staff-cmrl",
    role: "venue_staff",
    venue_id: "venue-cmrl-central",
    display_alias: "CMRL Central Desk"
  },
  staff_mas: {
    key: "staff_mas",
    label: "Venue Staff — MGR Railway",
    user_id: "usr-staff-mas",
    role: "venue_staff",
    venue_id: "venue-mas-railway",
    display_alias: "MGR Central Desk"
  },
  staff_iitm: {
    key: "staff_iitm",
    label: "Venue Staff — IIT Madras",
    user_id: "usr-staff-iitm",
    role: "venue_staff",
    venue_id: "venue-iitm-campus",
    display_alias: "IITM Campus Desk"
  },
  staff_express: {
    key: "staff_express",
    label: "Venue Staff — Express Ave",
    user_id: "usr-staff-express",
    role: "venue_staff",
    venue_id: "venue-express-ave",
    display_alias: "Express Ave Desk"
  },
  admin_fynder: {
    key: "admin_fynder",
    label: "Ops Admin — FYNDER",
    user_id: "usr-admin-fynder",
    role: "admin",
    venue_id: null,
    display_alias: "FYNDER Ops Admin"
  }
};

export function resolveApiUrl(path) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${RAW_API_BASE}${clean}`;
}

export function resolveRootUrl(path) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${API_ORIGIN}${clean}`;
}

export function resolveMediaUrl(path) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${API_ORIGIN}${clean}`;
}

export function resolveWsUrl(path) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  const isHttps = typeof window !== "undefined" && window.location.protocol === "https:";
  const wsProto = isHttps ? "wss:" : "ws:";
  const host = typeof window !== "undefined" ? window.location.host : "localhost:8000";

  if (RAW_WS_BASE) {
    if (/^wss?:\/\//i.test(RAW_WS_BASE)) {
      return `${RAW_WS_BASE}${clean}`;
    }
    const baseClean = RAW_WS_BASE.startsWith("/") ? RAW_WS_BASE : `/${RAW_WS_BASE}`;
    return `${wsProto}//${host}${baseClean}${clean}`;
  }
  if (API_ORIGIN) {
    const wsOrigin = API_ORIGIN.replace(/^http/i, "ws");
    return `${wsOrigin}/api/v1/ws${clean}`;
  }
  return `${wsProto}//${host}/api/v1/ws${clean}`;
}

export class ApiError extends Error {
  constructor(message, { status = 0, errorCode = "api_error", detail = "", requestId = "", retryAfter = 0, payload = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errorCode = errorCode;
    this.detail = detail || message;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
    this.payload = payload;
  }
}

const AUTH_STORAGE_KEY = "fynder_auth_v2";

function loadInitialAuth() {
  const fallback = {
    presetKey: "citizen_ananya",
    user: {
      id: PERSONA_PRESETS.citizen_ananya.user_id,
      role: PERSONA_PRESETS.citizen_ananya.role,
      venue_id: PERSONA_PRESETS.citizen_ananya.venue_id,
      display_alias: PERSONA_PRESETS.citizen_ananya.display_alias
    },
    accessToken: "",
    gatewayApiKey: ""
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed?.user?.id) return fallback;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

let authState = loadInitialAuth();
const authListeners = new Set();

function persistAuth() {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authState));
    } catch {
      // Ignore private-mode storage errors
    }
  }
  authListeners.forEach((fn) => fn(authState));
}

export function getAuthState() {
  return authState;
}

export function subscribeAuth(listener) {
  authListeners.add(listener);
  listener(authState);
  return () => authListeners.delete(listener);
}

export function setManualAuth({ accessToken = "", gatewayApiKey = "", user = null, presetKey = "custom" }) {
  authState = {
    presetKey,
    user: user || authState.user,
    accessToken: accessToken.trim(),
    gatewayApiKey: gatewayApiKey.trim()
  };
  persistAuth();
  return authState;
}

export async function switchPersona(presetKey, { gatewayApiKey } = {}) {
  const preset = PERSONA_PRESETS[presetKey];
  if (!preset) {
    throw new Error(`Unknown persona preset: ${presetKey}`);
  }
  const activeKey = gatewayApiKey !== undefined ? gatewayApiKey : authState.gatewayApiKey;

  try {
    const tokenResp = await mintAuthToken(
      {
        user_id: preset.user_id,
        role: preset.role,
        venue_id: preset.venue_id,
        display_alias: preset.display_alias
      },
      activeKey
    );
    authState = {
      presetKey: preset.key,
      user: tokenResp.user,
      accessToken: tokenResp.access_token,
      gatewayApiKey: activeKey
    };
    persistAuth();
    return authState;
  } catch (err) {
    // Allow persona switch in UI even if token mint fails (e.g. LIVE mode without key),
    // preserving explicit RBAC visibility when protected routes reject unauthenticated/citizen calls.
    authState = {
      presetKey: preset.key,
      user: {
        id: preset.user_id,
        role: preset.role,
        venue_id: preset.venue_id,
        display_alias: preset.display_alias
      },
      accessToken: "",
      gatewayApiKey: activeKey
    };
    persistAuth();
    if (err instanceof ApiError && err.status === 401) {
      throw err;
    }
    return authState;
  }
}

// Live Telemetry Store (drives SystemInspectorModal)
const MAX_TELEMETRY = 60;
const telemetryEvents = [];
const telemetryListeners = new Set();

function emitTelemetry() {
  const snap = getTelemetrySnapshot();
  telemetryListeners.forEach((fn) => fn(snap));
}

function recordTelemetry(entry) {
  telemetryEvents.unshift(entry);
  if (telemetryEvents.length > MAX_TELEMETRY) {
    telemetryEvents.length = MAX_TELEMETRY;
  }
  emitTelemetry();
}

export function clearTelemetry() {
  telemetryEvents.length = 0;
  emitTelemetry();
}

export function getTelemetrySnapshot() {
  let cacheHits = 0;
  let cacheMisses = 0;
  let rateLimited429 = 0;
  let totalLatency = 0;
  for (const ev of telemetryEvents) {
    if (ev.xCache === "HIT") cacheHits += 1;
    if (ev.xCache === "MISS") cacheMisses += 1;
    if (ev.status === 429) rateLimited429 += 1;
    totalLatency += ev.latencyMs || 0;
  }
  const cacheTotal = cacheHits + cacheMisses;
  return {
    events: [...telemetryEvents],
    summary: {
      totalRequests: telemetryEvents.length,
      cacheHits,
      cacheMisses,
      hitRatePct: cacheTotal > 0 ? Math.round((cacheHits / cacheTotal) * 1000) / 10 : 0,
      rateLimited429,
      avgLatencyMs: telemetryEvents.length > 0 ? Math.round(totalLatency / telemetryEvents.length) : 0
    }
  };
}

export function subscribeTelemetry(listener) {
  telemetryListeners.add(listener);
  listener(getTelemetrySnapshot());
  return () => telemetryListeners.delete(listener);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createTraceId() {
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function apiRequest(
  path,
  {
    method = "GET",
    body = undefined,
    headers = {},
    timeoutMs = undefined,
    retry = undefined,
    skipRetryOn429 = false,
    rootRelative = false,
    signal: externalSignal = undefined,
    omitAuth = false
  } = {}
) {
  const upperMethod = method.toUpperCase();
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const effectiveTimeout = timeoutMs ?? (isFormData ? 15000 : 8000);
  const idempotent = upperMethod === "GET" || upperMethod === "HEAD";
  const maxAttempts = retry ?? (idempotent ? 3 : 1);
  const url = rootRelative ? resolveRootUrl(path) : resolveApiUrl(path);

  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const traceId = createTraceId();
    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeout);

    const reqHeaders = new Headers(headers);
    reqHeaders.set("X-Request-ID", traceId);
    if (!omitAuth) {
      let storedToken = "";
      if (typeof window !== "undefined") {
        try {
          storedToken = window.localStorage.getItem("fynder_token") || "";
        } catch {
          storedToken = "";
        }
      }
      const bearerToken = authState?.accessToken || storedToken;
      if (authState?.user?.id) {
        reqHeaders.set("X-User-Id", authState.user.id);
      }
      if (bearerToken) {
        reqHeaders.set("Authorization", `Bearer ${bearerToken}`);
      } else if (authState?.gatewayApiKey && authState?.user?.id) {
        reqHeaders.set("X-Api-Key", authState.gatewayApiKey);
        reqHeaders.set("X-Role", authState.user.role);
        if (authState.user.venue_id) {
          reqHeaders.set("X-Venue-Id", authState.user.venue_id);
        }
      }
    }

    let reqBody = body;
    if (body !== undefined && !isFormData && typeof body !== "string") {
      reqHeaders.set("Content-Type", "application/json");
      reqBody = JSON.stringify(body);
    }

    const started = performance.now();
    try {
      const resp = await fetch(url, {
        method: upperMethod,
        headers: reqHeaders,
        body: reqBody,
        cache: "no-store",
        signal: controller.signal
      });
      const latencyMs = Math.round(performance.now() - started);

      const xCache = (resp.headers.get("X-Cache") || "").toUpperCase() || "—";
      const xCacheTtl = resp.headers.get("X-Cache-TTL") || null;
      const xRequestId = resp.headers.get("X-Request-ID") || traceId;
      const rateLimitLimit = resp.headers.get("X-RateLimit-Limit");
      const rateLimitRemaining = resp.headers.get("X-RateLimit-Remaining");
      const retryAfterHeader = Number(resp.headers.get("Retry-After") || "0");
      const venueQuotaRemaining = resp.headers.get("X-Venue-Quota-Remaining");

      let parsed = null;
      const contentType = resp.headers.get("content-type") || "";
      if (resp.status !== 204 && resp.status !== 304) {
        if (contentType.includes("application/json")) {
          parsed = await resp.json().catch(() => null);
        } else {
          const text = await resp.text().catch(() => "");
          parsed = text ? { detail: text } : null;
        }
      }

      recordTelemetry({
        id: `${traceId}-${attempt}`,
        ts: new Date().toISOString(),
        method: upperMethod,
        path,
        status: resp.status,
        xCache,
        xCacheTtl,
        xRequestId,
        rateLimitLimit,
        rateLimitRemaining,
        venueQuotaRemaining,
        latencyMs,
        attempts: attempt,
        ok: resp.ok,
        error: resp.ok ? null : parsed?.detail || `HTTP ${resp.status}`
      });

      if (resp.ok || resp.status === 304) {
        return parsed;
      }

      const retryAfter = retryAfterHeader || Number(parsed?.retry_after_seconds || 0);
      const apiErr = new ApiError(parsed?.detail || `Request failed with HTTP ${resp.status}`, {
        status: resp.status,
        errorCode: parsed?.error_code || "http_error",
        detail: parsed?.detail || `Request failed with HTTP ${resp.status}`,
        requestId: parsed?.request_id || xRequestId,
        retryAfter,
        payload: parsed
      });

      const isTransientStatus =
        resp.status === 502 ||
        resp.status === 503 ||
        resp.status === 504 ||
        (resp.status === 429 && !skipRetryOn429 && retryAfter <= 2);

      if (attempt < maxAttempts && isTransientStatus) {
        const backoff = Math.random() * Math.min(2000, 250 * 2 ** (attempt - 1));
        await sleep(backoff);
        lastError = apiErr;
        continue;
      }

      throw apiErr;
    } catch (err) {
      if (err instanceof ApiError) {
        throw err;
      }
      const latencyMs = Math.round(performance.now() - started);
      const isAbort = err?.name === "AbortError";
      const msg = timedOut
        ? `Request aborted after ${effectiveTimeout}ms timeout`
        : isAbort
          ? "Request cancelled"
          : err?.message || "Network connection error";

      recordTelemetry({
        id: `${traceId}-${attempt}`,
        ts: new Date().toISOString(),
        method: upperMethod,
        path,
        status: timedOut ? 408 : 0,
        xCache: "—",
        xCacheTtl: null,
        xRequestId: traceId,
        rateLimitLimit: null,
        rateLimitRemaining: null,
        venueQuotaRemaining: null,
        latencyMs,
        attempts: attempt,
        ok: false,
        error: msg
      });

      const wrapped = new ApiError(msg, {
        status: timedOut ? 504 : 0,
        errorCode: timedOut ? "client_timeout" : isAbort ? "aborted" : "network_error",
        detail: msg,
        requestId: traceId
      });

      if (externalSignal?.aborted) {
        throw wrapped;
      }

      if (attempt < maxAttempts) {
        const backoff = Math.random() * Math.min(2000, 250 * 2 ** (attempt - 1));
        await sleep(backoff);
        lastError = wrapped;
        continue;
      }
      throw wrapped;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  throw lastError || new ApiError("Request failed after retries");
}

// --- Domain & System API Methods ---

export function listLostPosts({ category = "", statusFilter = "" } = {}) {
  const qs = new URLSearchParams();
  if (category) qs.set("category", category);
  if (statusFilter) qs.set("status_filter", statusFilter);
  const query = qs.toString();
  return apiRequest(`/items/lost${query ? `?${query}` : ""}`);
}

export function createLostPost(formData) {
  return apiRequest("/items/lost", { method: "POST", body: formData, timeoutMs: 15000 });
}

export function listFoundPosts({ category = "", venueId = "", statusFilter = "" } = {}) {
  const qs = new URLSearchParams();
  if (category) qs.set("category", category);
  if (venueId) qs.set("venue_id", venueId);
  if (statusFilter) qs.set("status_filter", statusFilter);
  const query = qs.toString();
  return apiRequest(`/items/found${query ? `?${query}` : ""}`);
}

export function createFoundPost(formData) {
  return apiRequest("/items/found", { method: "POST", body: formData, timeoutMs: 15000 });
}

export function listClaims() {
  return apiRequest("/claims");
}

export function createLockscreenChallenge(payload) {
  return apiRequest("/claims/lockscreen-challenge", { method: "POST", body: payload });
}

export function verifyLockscreen(payload) {
  return apiRequest("/claims/verify-lockscreen", { method: "POST", body: payload });
}

export function verifyMatch(payload, opts = {}) {
  return apiRequest("/claims/verify-match", {
    method: "POST",
    body: payload,
    skipRetryOn429: true,
    ...opts
  });
}

export function getClaimChat(claimId) {
  return apiRequest(`/claims/${encodeURIComponent(claimId)}/chat`);
}

export function postClaimChat(claimId, payload) {
  return apiRequest(`/claims/${encodeURIComponent(claimId)}/chat`, {
    method: "POST",
    body: payload
  });
}

export function executeHandover(claimId, payload) {
  return apiRequest(`/claims/${encodeURIComponent(claimId)}/handover`, {
    method: "POST",
    body: payload
  });
}

export function triggerAutoRefund(itemId, { simulateExpiry = false } = {}) {
  return apiRequest(
    `/claims/${encodeURIComponent(itemId)}/auto-refund?simulate_expiry=${simulateExpiry ? "true" : "false"}`,
    {
      method: "POST",
      body: { simulate_expiry: simulateExpiry }
    }
  );
}

export function getEscrowStatus(itemId) {
  return apiRequest(`/claims/${encodeURIComponent(itemId)}/escrow`);
}

export function listSmartTags() {
  return apiRequest("/tags");
}

export function createSmartTag(payload) {
  return apiRequest("/tags/create", { method: "POST", body: payload });
}

export function scanSmartTag(tagId, { location = "CMRL Central Gate B", notify = true } = {}) {
  const qs = new URLSearchParams({
    location,
    notify: notify ? "true" : "false"
  });
  return apiRequest(`/tags/scan/${encodeURIComponent(tagId)}?${qs.toString()}`);
}

export function venueIntake(formData) {
  return apiRequest("/venue/intake", { method: "POST", body: formData, timeoutMs: 15000 });
}

export function getVenueAnalytics(venueId) {
  const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
  return apiRequest(`/venue/analytics${qs}`);
}

export function mintAuthToken(payload, gatewayApiKey = "") {
  const headers = gatewayApiKey ? { "X-Api-Key": gatewayApiKey } : {};
  return apiRequest("/auth/token", { method: "POST", body: payload, headers, omitAuth: true });
}

export function getSystemHealth() {
  return apiRequest("/system/health");
}

export function getSystemServices(includeStale = false) {
  return apiRequest(`/system/services?include_stale=${includeStale ? "true" : "false"}`);
}

export function getSystemResilience() {
  return apiRequest("/system/resilience");
}

export function runCronSweep() {
  return apiRequest("/system/cron/run", { method: "POST" });
}

export function getAsyncJob(jobId) {
  return apiRequest(`/jobs/${encodeURIComponent(jobId)}`);
}

export function getHealthLive() {
  return apiRequest("/health/live", { rootRelative: true });
}

export function getHealthReady() {
  return apiRequest("/health/ready", { rootRelative: true });
}

// --- FYNDER v2.0 Additive API Helpers ---

export function registerUser(payload) {
  return apiRequest("/auth/register", { method: "POST", body: payload, omitAuth: true });
}

export function loginUser(payload) {
  return apiRequest("/auth/login", { method: "POST", body: payload, omitAuth: true });
}

export function fetchMe() {
  return apiRequest("/auth/me");
}

export function fetchSafeDropVenues({ city = "", venueType = "" } = {}) {
  const qs = new URLSearchParams();
  if (city) qs.set("city", city);
  if (venueType) qs.set("venue_type", venueType);
  const query = qs.toString();
  return apiRequest(`/venues/safe-drop${query ? `?${query}` : ""}`);
}

export function updateLostAlert(itemId, payload) {
  return apiRequest(`/items/lost/${encodeURIComponent(itemId)}`, {
    method: "PATCH",
    body: payload
  });
}

export function getCustodyReceiptUrl(itemId) {
  return resolveApiUrl(`/items/found/${encodeURIComponent(itemId)}/receipt.pdf`);
}

export function createProxyQr(claimId, payload) {
  return apiRequest(`/claims/${encodeURIComponent(claimId)}/proxy-qr`, {
    method: "POST",
    body: payload
  });
}

export function fetchDisputes({ status = "" } = {}) {
  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  const query = qs.toString();
  return apiRequest(`/disputes${query ? `?${query}` : ""}`);
}

export function createDispute(payload) {
  return apiRequest("/disputes", { method: "POST", body: payload });
}

export function resolveDispute(disputeId, payload) {
  return apiRequest(`/disputes/${encodeURIComponent(disputeId)}/resolve`, {
    method: "PATCH",
    body: payload
  });
}

export function updateSmartTag(tagId, payload) {
  return apiRequest(`/tags/${encodeURIComponent(tagId)}`, {
    method: "PATCH",
    body: payload
  });
}

export function getPublicSmartTag(tagId) {
  return apiRequest(`/tags/public/${encodeURIComponent(tagId)}`, { omitAuth: true });
}

export function getVenueExportCsvUrl(venueId = "") {
  const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
  return resolveApiUrl(`/venue/export.csv${qs}`);
}

// --- FYNDER Wave 6 — Commercial SaaS & AI Match Helpers ---

export function getSaasPlans() {
  return apiRequest("/saas/plans");
}

export function onboardVenueSaas(payload) {
  return apiRequest("/saas/onboard", {
    method: "POST",
    body: payload
  });
}

export function getPlatformRevenue() {
  return apiRequest("/saas/revenue");
}

export function getAiMatchCandidates({ lostPostId = "" } = {}) {
  const qs = lostPostId ? `?lost_post_id=${encodeURIComponent(lostPostId)}` : "";
  return apiRequest(`/items/matches${qs}`);
}
