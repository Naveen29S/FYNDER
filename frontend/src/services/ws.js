import { resolveWsUrl } from "./api.js";

function normalizeWsPath(path) {
  const raw = String(path || "").trim();
  if (!raw) return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

export function buildWsUrl(path) {
  const cleanPath = normalizeWsPath(path);
  const envWsBase = (import.meta.env?.VITE_WS_BASE_URL || "").trim().replace(/\/+$/, "");
  const envApiBase = (import.meta.env?.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
  const hasWindow = typeof window !== "undefined" && Boolean(window.location);
  const pageProto = hasWindow && window.location.protocol === "https:" ? "wss:" : "ws:";
  const pageHost = hasWindow ? window.location.host : "localhost:8000";

  if (/^wss?:\/\//i.test(cleanPath)) {
    return pageProto === "wss:" ? cleanPath.replace(/^ws:/i, "wss:") : cleanPath;
  }

  const strippedPath = cleanPath.startsWith("/api/v1/ws/")
    ? cleanPath.slice("/api/v1/ws".length)
    : cleanPath;

  if (envWsBase) {
    let base = envWsBase;
    if (/^https?:\/\//i.test(base)) {
      base = base.replace(/^http/i, "ws");
    } else if (!/^wss?:\/\//i.test(base)) {
      const rel = base.startsWith("/") ? base : `/${base}`;
      base = `${pageProto}//${pageHost}${rel}`;
    }
    if (pageProto === "wss:" && /^ws:\/\//i.test(base)) {
      base = base.replace(/^ws:/i, "wss:");
    }
    if (!base.endsWith("/api/v1/ws") && !base.endsWith("/ws")) {
      base = base.endsWith("/api/v1") ? `${base}/ws` : `${base}/api/v1/ws`;
    }
    return `${base}${strippedPath}`;
  }

  if (envApiBase && /^https?:\/\//i.test(envApiBase)) {
    try {
      const parsed = new URL(envApiBase);
      const wsProto = parsed.protocol === "https:" || pageProto === "wss:" ? "wss:" : "ws:";
      return `${wsProto}//${parsed.host}/api/v1/ws${strippedPath}`;
    } catch {
      // Fall through to resolveWsUrl
    }
  }

  const resolved = resolveWsUrl(strippedPath);
  if (pageProto === "wss:" && /^ws:\/\//i.test(resolved)) {
    return resolved.replace(/^ws:/i, "wss:");
  }
  return resolved;
}

export function computeReconnectDelayMs(attempt, baseMs = 1000, capMs = 30000) {
  const safeAttempt = Math.max(0, Number(attempt) || 0);
  const exp = Math.min(capMs, baseMs * 2 ** safeAttempt);
  // Bounded jitter (75% - 100% of exponential step) prevents thundering-herd reconnects
  return Math.round(exp * (0.75 + Math.random() * 0.25));
}

export class FynderWsClient {
  constructor(
    path,
    {
      onMessage,
      onStatusChange,
      onError,
      maxRetries = 8,
      keepaliveMs = 25000,
      baseBackoffMs = 1000,
      maxBackoffMs = 30000
    } = {}
  ) {
    this.path = path;
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
    this.onError = onError;
    this.maxRetries = maxRetries;
    this.keepaliveMs = keepaliveMs;
    this.baseBackoffMs = baseBackoffMs;
    this.maxBackoffMs = maxBackoffMs;

    this.socket = null;
    this.attempt = 0;
    this.closedByUser = false;
    this.reconnectTimer = null;
    this.keepaliveTimer = null;
  }

  connect() {
    this.closedByUser = false;
    this._clearReconnectTimer();
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this._openSocket();
  }

  _emitStatus(status) {
    if (this.onStatusChange) {
      this.onStatusChange(status);
    }
  }

  _clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _detachSocket(ws) {
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
  }

  _openSocket() {
    if (this.closedByUser) return;
    if (typeof WebSocket === "undefined") {
      this._emitStatus("unsupported");
      return;
    }

    this._clearReconnectTimer();
    const url = buildWsUrl(this.path);
    this._emitStatus(this.attempt > 0 ? "reconnecting" : "connecting");

    try {
      const ws = new WebSocket(url);
      this.socket = ws;

      ws.onopen = () => {
        if (this.closedByUser || this.socket !== ws) return;
        this.attempt = 0;
        this._emitStatus("open");
        this._startKeepalive();
      };

      ws.onmessage = (event) => {
        if (this.closedByUser || this.socket !== ws) return;
        try {
          const parsed = JSON.parse(event.data);
          if (this.onMessage) {
            this.onMessage(parsed);
          }
        } catch {
          // Ignore non-JSON frames
        }
      };

      ws.onerror = (err) => {
        if (this.closedByUser || this.socket !== ws) return;
        if (this.onError) {
          this.onError(err);
        }
      };

      ws.onclose = (event) => {
        this._stopKeepalive();
        if (this.socket === ws) {
          this.socket = null;
        }
        this._detachSocket(ws);

        if (this.closedByUser) {
          this._emitStatus("closed");
          return;
        }

        // Application-level permanent close codes from FastAPI ws.py
        if (event?.code === 4403) {
          this._emitStatus("forbidden");
          return;
        }
        if (event?.code === 4404) {
          this._emitStatus("not_found");
          return;
        }

        if (this.attempt >= this.maxRetries) {
          this._emitStatus("disconnected");
          return;
        }

        const delayMs = computeReconnectDelayMs(
          this.attempt,
          this.baseBackoffMs,
          this.maxBackoffMs
        );
        this.attempt += 1;
        this._emitStatus("reconnecting");

        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this._openSocket();
        }, delayMs);
      };
    } catch (err) {
      if (this.onError) {
        this.onError(err);
      }
      this._emitStatus("disconnected");
    }
  }

  _startKeepalive() {
    this._stopKeepalive();
    this.keepaliveTimer = setInterval(() => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        try {
          this.socket.send(JSON.stringify({ type: "ping" }));
        } catch {
          // Socket close handler will manage reconnection
        }
      }
    }, this.keepaliveMs);
  }

  _stopKeepalive() {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  sendJson(payload) {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  close() {
    this.closedByUser = true;
    this._stopKeepalive();
    this._clearReconnectTimer();
    if (this.socket) {
      const activeSocket = this.socket;
      this.socket = null;
      this._detachSocket(activeSocket);
      try {
        activeSocket.close(1000, "client_closed");
      } catch {
        // Ignore close race
      }
    }
    this._emitStatus("closed");
  }
}
