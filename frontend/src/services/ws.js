import { resolveWsUrl } from "./api.js";

export class FynderWsClient {
  constructor(path, { onMessage, onStatusChange, onError, maxRetries = 8 } = {}) {
    this.path = path;
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
    this.onError = onError;
    this.maxRetries = maxRetries;

    this.socket = null;
    this.attempt = 0;
    this.closedByUser = false;
    this.reconnectTimer = null;
    this.keepaliveTimer = null;
  }

  connect() {
    this.closedByUser = false;
    this._openSocket();
  }

  _emitStatus(status) {
    if (this.onStatusChange) {
      this.onStatusChange(status);
    }
  }

  _openSocket() {
    if (this.closedByUser) return;
    if (typeof WebSocket === "undefined") {
      this._emitStatus("unsupported");
      return;
    }

    const url = resolveWsUrl(this.path);
    this._emitStatus(this.attempt > 0 ? "reconnecting" : "connecting");

    try {
      const ws = new WebSocket(url);
      this.socket = ws;

      ws.onopen = () => {
        this.attempt = 0;
        this._emitStatus("open");
        this._startKeepalive();
      };

      ws.onmessage = (event) => {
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
        if (this.onError) {
          this.onError(err);
        }
      };

      ws.onclose = (event) => {
        this._stopKeepalive();
        this.socket = null;

        if (this.closedByUser) {
          this._emitStatus("closed");
          return;
        }

        // Application-level permanent close codes from FastAPI ws.py
        if (event.code === 4403) {
          this._emitStatus("forbidden");
          return;
        }
        if (event.code === 4404) {
          this._emitStatus("not_found");
          return;
        }

        if (this.attempt >= this.maxRetries) {
          this._emitStatus("disconnected");
          return;
        }

        // Full-jitter exponential backoff (015/111, 016/111)
        const capMs = 12000;
        const baseMs = 500;
        const maxDelay = Math.min(capMs, baseMs * 2 ** this.attempt);
        const delayMs = Math.round(Math.random() * maxDelay);
        this.attempt += 1;
        this._emitStatus("reconnecting");

        this.reconnectTimer = setTimeout(() => {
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
        this.socket.send(JSON.stringify({ type: "ping" }));
      }
    }, 25000);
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
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.close(1000, "client_closed");
      } catch {
        // Ignore close race
      }
      this.socket = null;
    }
    this._emitStatus("closed");
  }
}
