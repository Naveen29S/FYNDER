import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");

// Minimal browser globals for testing api.js & ws.js in Node
globalThis.window = {
  location: { protocol: "http:", host: "localhost:5173" },
  localStorage: {
    _store: new Map(),
    getItem(k) {
      return this._store.has(k) ? this._store.get(k) : null;
    },
    setItem(k, v) {
      this._store.set(k, String(v));
    }
  }
};
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const {
  ApiError,
  apiRequest,
  clearTelemetry,
  getTelemetrySnapshot,
  resolveApiUrl,
  resolveMediaUrl,
  resolveRootUrl,
  resolveWsUrl,
  setManualAuth,
  switchPersona
} = await import("../src/services/api.js");
const { FynderWsClient } = await import("../src/services/ws.js");

describe("FYNDER Frontend Services (api.js, ws.js & PWA assets)", () => {
  const originalFetch = globalThis.fetch;
  const originalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    clearTelemetry();
    setManualAuth({ accessToken: "", gatewayApiKey: "", presetKey: "citizen_ananya" });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.WebSocket = originalWebSocket;
  });

  it("resolves API, root health, media, and WS URLs cleanly", () => {
    assert.equal(resolveApiUrl("/items/found"), "/api/v1/items/found");
    assert.equal(resolveRootUrl("/health/ready"), "/health/ready");
    assert.equal(resolveMediaUrl("/uploads/blurred/a.jpg"), "/uploads/blurred/a.jpg");
    assert.equal(resolveMediaUrl("https://cdn.example.com/a.jpg"), "https://cdn.example.com/a.jpg");
    assert.equal(resolveWsUrl("/claims/clm-1"), "ws://localhost:5173/api/v1/ws/claims/clm-1");
  });

  it("tracks X-Cache HIT/MISS, X-Request-ID, and hit rate in telemetry", async () => {
    let call = 0;
    globalThis.fetch = async (_url, opts) => {
      call += 1;
      assert.ok(opts.headers.get("X-Request-ID"));
      assert.equal(opts.cache, "no-store");
      const hit = call === 2 ? "HIT" : "MISS";
      return new Response(JSON.stringify([{ id: "found-1" }]), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "X-Cache": hit,
          "X-Cache-TTL": "30",
          "X-Request-ID": opts.headers.get("X-Request-ID"),
          "X-RateLimit-Remaining": "98"
        }
      });
    };

    const r1 = await apiRequest("/items/found");
    const r2 = await apiRequest("/items/found");
    assert.equal(r1.length, 1);
    assert.equal(r2.length, 1);

    const snap = getTelemetrySnapshot();
    assert.equal(snap.summary.totalRequests, 2);
    assert.equal(snap.summary.cacheMisses, 1);
    assert.equal(snap.summary.cacheHits, 1);
    assert.equal(snap.summary.hitRatePct, 50);
  });

  it("retries idempotent GET on transient 503 and does NOT retry POST or 400", async () => {
    let getCalls = 0;
    globalThis.fetch = async () => {
      getCalls += 1;
      if (getCalls < 2) {
        return new Response(JSON.stringify({ detail: "Upstream busy" }), {
          status: 503,
          headers: { "content-type": "application/json" }
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };

    const res = await apiRequest("/system/health");
    assert.equal(res.ok, true);
    assert.equal(getCalls, 2);

    // Non-idempotent POST must NOT retry even on 400
    let postCalls = 0;
    globalThis.fetch = async () => {
      postCalls += 1;
      return new Response(JSON.stringify({ detail: "Bad input", error_code: "bad_req" }), {
        status: 400,
        headers: { "content-type": "application/json" }
      });
    };
    await assert.rejects(
      () => apiRequest("/claims/verify-match", { method: "POST", body: {} }),
      (err) => err instanceof ApiError && err.status === 400 && err.errorCode === "bad_req"
    );
    assert.equal(postCalls, 1);
  });

  it("captures HTTP 429 Retry-After without retrying POST", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          detail: "Rate limit exceeded",
          error_code: "rate_limit_exceeded",
          retry_after_seconds: 12
        }),
        {
          status: 429,
          headers: {
            "content-type": "application/json",
            "Retry-After": "12",
            "X-RateLimit-Remaining": "0"
          }
        }
      );
    };

    await assert.rejects(
      () => apiRequest("/claims/verify-match", { method: "POST", body: {}, skipRetryOn429: true }),
      (err) => err instanceof ApiError && err.status === 429 && err.retryAfter === 12
    );
    assert.equal(calls, 1);
    assert.equal(getTelemetrySnapshot().summary.rateLimited429, 1);
  });

  it("mints persona JWT and attaches Authorization Bearer header", async () => {
    const seenHeaders = [];
    globalThis.fetch = async (url, opts) => {
      seenHeaders.push({ url, auth: opts.headers.get("Authorization") });
      if (String(url).endsWith("/auth/token")) {
        return new Response(
          JSON.stringify({
            access_token: "jwt-staff-token",
            token_type: "bearer",
            user: {
              id: "usr-staff-cmrl",
              role: "venue_staff",
              venue_id: "venue-cmrl-central",
              display_alias: "CMRL Central Desk",
              digilocker_verified: true
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ venue_id: "venue-cmrl-central" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };

    await switchPersona("staff_cmrl");
    await apiRequest("/venue/analytics?venue_id=venue-cmrl-central");
    assert.equal(seenHeaders[0].auth, null);
    assert.equal(seenHeaders[1].auth, "Bearer jwt-staff-token");
  });

  it("aborts slow requests cleanly via AbortController timeout", async () => {
    globalThis.fetch = (_url, opts) =>
      new Promise((_resolve, reject) => {
        opts.signal.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });

    await assert.rejects(
      () => apiRequest("/items/found", { timeoutMs: 25, retry: 1 }),
      (err) => err instanceof ApiError && err.status === 504 && err.errorCode === "client_timeout"
    );
  });

  it("handles WebSocket messages and stops permanently on 4403 chat-locked close", () => {
    const statuses = [];
    const received = [];
    let instance = null;

    globalThis.WebSocket = class MockWebSocket {
      static OPEN = 1;
      constructor(url) {
        this.url = url;
        this.readyState = 1;
        this.sent = [];
        instance = this;
      }
      send(data) {
        this.sent.push(data);
      }
      close(code = 1000) {
        this.readyState = 3;
        if (this.onclose) this.onclose({ code });
      }
    };

    const client = new FynderWsClient("/claims/clm-test", {
      onStatusChange: (s) => statuses.push(s),
      onMessage: (m) => received.push(m)
    });
    client.connect();
    instance.onopen();
    assert.equal(client.sendJson({ body: "Meet at Gate B" }), true);
    assert.equal(instance.sent.length, 1);

    instance.onmessage({ data: JSON.stringify({ type: "chat_message", body: "Meet at Gate B" }) });
    assert.equal(received[0].type, "chat_message");

    // Simulate locked claim permanent close code 4403 -> must NOT schedule reconnect
    instance.onclose({ code: 4403 });
    assert.equal(statuses.at(-1), "forbidden");
    client.close();
  });

  it("ships valid PWA manifest.json, icon.svg, and sw.js enforcing network-only API/WS routes", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(frontendRoot, "public", "manifest.json"), "utf8"));
    assert.equal(manifest.display, "standalone");
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
    assert.ok(fs.existsSync(path.join(frontendRoot, "public", "icon.svg")));

    const swText = fs.readFileSync(path.join(frontendRoot, "public", "sw.js"), "utf8");
    assert.match(swText, /\/api\//);
    assert.match(swText, /\/ws\//);
    assert.match(swText, /\/uploads\//);
  });
});
