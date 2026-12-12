# FYNDER — Verified System Design Architecture & Implementation Plan

> **Audit & Planning Baseline (`2026-12-11`):**
> - Base product specification copied verbatim into [FYNDER.md](file:///D:/FYNDER/FYNDER.md) from [fynder.md](file:///C:/Users/NAVEEN__29/Downloads/fynder.md).
> - Verified workspace state prior to planning: `D:\FYNDER` contained **0 files** (newly created empty directory), so **none** of the 16 system design concepts are implemented in code yet.
> - Verified local toolchain on this machine: **Python `3.12.10`**, **Node `v22.22.3`**, **npm `10.9.8`**, **Docker `29.6.1`**, **`kubectl`**, and **Git `2.54.0`** (`pytest` is not installed globally and will be installed inside the project virtual environment).

---

## 1. 16-Concept Verification Audit Matrix

This matrix audits all **15 uploaded system design concepts** plus **Caching** against (a) the current workspace (`D:\FYNDER`), (b) the base spec ([FYNDER.md](file:///D:/FYNDER/FYNDER.md)), and (c) the concrete implementation & test gates required before any concept is marked verified.

| # | Concept (Card Ref) | Category | In `D:\FYNDER` Codebase? | In Base Spec (`FYNDER.md`)? | Planned Target Components | Verification Gate (How We Prove It Works) |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Rate Limiting** (`001/111`) | Traffic & Networking | Implemented & Verified (`pytest` + Nginx) | Missing | `infra/nginx/nginx.conf` (`limit_req_zone`) + `backend/app/middleware/rate_limiter.py` (sliding-window per user & IP, Redis + in-memory fallback) | `pytest` bursts `POST /api/v1/claims/verify-match` & `/items/found` past threshold and asserts HTTP `429` + `Retry-After` / `X-RateLimit-*` headers |
| 2 | **Load Balancing** (`003/111`) | Traffic & Networking | Implemented & Verified (`pytest` + Nginx/K8s) | Missing | `infra/nginx/nginx.conf` (`upstream fynder_api`), `docker-compose.yml` scalable backend service, `infra/k8s/backend-service.yaml`, `/health/live` & `/health/ready` | Config check + multi-replica service setup + `/health/live` (`200`) & `/health/ready` (`200`/`503`) probe tests |
| 3 | **Reverse Proxy** (`004/111`) | Traffic & Networking | Implemented & Verified (Nginx + `backend` privacy guard) | Missing | `infra/nginx/nginx.conf` (single public entrypoint, TLS termination config, routing `/` -> PWA, `/api/` -> backend, `/ws/` -> WebSocket upgrade, blocking unblurred private paths) | Nginx config validation (`nginx -t` in CI) + path routing & `/uploads/private/` `403` block verification |
| 4 | **API Gateway** (`005/111`) | Traffic & Networking | Implemented & Verified (`pytest` + live browser RBAC) | Partial (FastAPI routers only) | Nginx gateway boundary + `backend/app/middleware/gateway.py` (JWT/API-key auth, role enforcement `citizen`/`venue_staff`/`admin`, Venue SaaS quotas, `X-Request-ID`, zero-leakage sanitizer) | `pytest` & live browser assert unauthorized role rejection (`401`/`403`), quota checks, `X-Request-ID` propagation, and `found_at`/`created_at` stripping |
| 5 | **CI/CD** (`006/111`) | Deployment & Infra | Implemented & Verified (YAML + local CI stages) | Missing | `.github/workflows/ci-cd.yml` (`ruff` + `pytest` -> `eslint` + `node --test` + `vite build` -> Hardhat compile/test -> Docker/K8s/Nginx validate -> deploy/rollback gate) | YAML validation + local execution of backend, frontend, contract, and compose stages |
| 6 | **Docker** (`007/111`) | Deployment & Infra | Implemented & Verified (`docker compose config`) | Specified (`docker-compose.yml`) | `backend/Dockerfile`, `frontend/Dockerfile`, `infra/nginx/Dockerfile`, `docker-compose.yml`, context `.dockerignore` files (non-root UID `10001`, multi-stage, `.env` runtime injection) | `docker compose config --quiet` validation + multi-stage Dockerfiles |
| 7 | **Kubernetes** (`008/111`) | Deployment & Infra | Implemented & Validated (YAML parsed) | Missing | `infra/k8s/`: `namespace.yaml`, `configmap.yaml`, `secret.example.yaml`, `backend-deployment.yaml` (3 replicas, UID `10001`), `backend-hpa.yaml`, `backend-service.yaml`, `worker-deployment.yaml`, `cronjob-auto-refund.yaml`, `frontend-deployment.yaml`, `redis-statefulset.yaml`, `postgres-statefulset.yaml`, `ingress.yaml` | `yaml.safe_load_all` clean across all 12 K8s manifests (`kubeconform -strict` in CI) |
| 8 | **Circuit Breaker** (`009/111`) | Reliability & Resilience | Implemented & Verified (`pytest` + live Inspector) | Missing | `backend/app/resilience/circuit_breaker.py` (`CLOSED` -> `OPEN` -> `HALF-OPEN`) wrapping Gemini Vision, Polygon Amoy RPC, and CEIR adapters | `pytest` injects consecutive upstream failures, asserts breaker transitions to `OPEN`, fails fast to sandbox fallback, then recovers via `HALF-OPEN` |
| 9 | **Service Discovery** (`013/111`) | Async & Communication | Implemented & Verified (`pytest` + live Inspector) | Missing | `backend/app/services/service_registry.py` (Register, Heartbeat/Keep-alive TTL, Query Location in Redis + in-memory fallback) + `GET /api/v1/system/services` + Docker/K8s DNS | `pytest` registers worker/API instances, expires stale heartbeat, and verifies `GET /api/v1/system/services` returns only healthy instances |
| 10 | **Timeout** (`014/111`) | Fault Tolerance & Resilience | Implemented & Verified (`pytest` + frontend `node --test`) | Missing | Nginx `proxy_*_timeout`, `backend/app/middleware/timeout.py` (request timeout -> `504`), `asyncio.wait_for`/`httpx` outbound timeouts, `frontend/src/services/api.js` `AbortController` timeout | `pytest` simulates slow upstream dependency -> `504`; frontend `services.test.mjs` verifies `AbortController` client timeout |
| 11 | **Retries** (`015/111`) | Fault Tolerance & Resilience | Implemented & Verified (`pytest` + frontend `node --test`) | Missing | `backend/app/resilience/retry.py` (max-attempt retry on transient `429`/`502`/`503`/`504`/timeouts; skips non-retryable `4xx`) + frontend idempotent GET retries | `pytest` & `services.test.mjs` simulate transient `503` -> retry succeeds; `400`/non-idempotent `POST` does NOT retry |
| 12 | **Message Queues** (`015/111`) | Async & Communication | Implemented & Verified (`pytest` + live browser) | Missing | `backend/app/services/message_queue.py` (FIFO producer/consumer over Redis Streams/List + `asyncio.Queue` local fallback) + `backend/app/worker.py` + `GET /api/v1/jobs/{job_id}` | `pytest` & live browser enqueue `ai.deep_forensics` / `smart_tag.scan_alert` jobs and verify `202` + worker completion (`completed` / DLQ) |
| 13 | **Exponential Backoff** (`016/111`) | Fault Tolerance & Resilience | Implemented & Verified (`pytest` + `ws.js` reconnect) | Missing | Full-jitter exponential delay (`min(cap, base * 2^attempt)` * random jitter) inside `backend/app/resilience/retry.py`, DLQ requeueing, and `ws.js` reconnects | `pytest` verifies bounded full-jitter backoff schedule across retry attempts without blocking the event loop |
| 14 | **Cron Jobs** (`019/111`) | Async & Communication | Implemented & Verified (`pytest` + live browser sweep) | Partial (manual `/auto-refund` only) | `backend/app/services/cron_scheduler.py` (14-day expired escrow auto-refund sweep, daily Venue SaaS analytics rollup, stale cache/OTP cleanup) + `infra/k8s/cronjob-auto-refund.yaml` | `pytest` runs scheduled auto-refund sweep against an expired escrow item and asserts automatic 100% owner refund; live UI triggers `/api/v1/system/cron/run` |
| 15 | **WebSockets** (`020/111`) | Async & Communication | Implemented & Verified (`pytest` + `node --test` + live browser) | Partial (masked chat mentioned, HTTP only) | `backend/app/routers/ws.py` (`WS /api/v1/ws/claims/{claim_id}`, `WS /api/v1/ws/alerts/{channel_id}` with Redis Pub/Sub + in-memory fallback) + PWA `FynderWsClient` | `pytest` & live browser verify chat gating (locked before verify, live bidirectional masked messaging after Tier A/B unlock) + QR scan live push |
| 16 | **Caching** *(Added Requirement)* | Performance & Cost Control | Implemented & Verified (`pytest` + `node --test` + live browser) | Missing | `backend/app/services/cache_service.py` (Cache-Aside over Redis + TTL/LRU in-memory fallback, `ETag` + `X-Cache: HIT\|MISS`), Nginx static edge cache for `/uploads/blurred/*`, PWA `public/sw.js` shell cache | `pytest` & live browser verify `MISS` -> `HIT` (`X-Cache` & `ETag` / `304`), automatic invalidation on mutations, and zero leakage of `found_at`/unblurred PII |

---

## 2. Unified System Architecture

Every external dependency and infrastructure tier supports **dual-mode operation** per [FYNDER.md](file:///D:/FYNDER/FYNDER.md):
- **LIVE Mode (Production / Docker / K8s):** Redis (Cache + Message Queue + Rate Limiter + Service Registry + WS Pub/Sub), PostgreSQL, Nginx Reverse Proxy / LB / Gateway, Gemini Vision API, Polygon Amoy RPC.
- **SANDBOX Mode (Local Zero-Config Dev):** In-memory TTL/LRU Cache, `asyncio.Queue` Message Queue, in-memory Rate Limiter & Service Registry, SQLite (`sqlite:///./fynder.db`), deterministic AI Forensics & UPI-Escrow Ledger.

```mermaid
flowchart TB
    User["User / Transit Desk Mobile PWA (React 18 + Vite + SW Shell Cache + AbortController Timeout)"]

    subgraph Edge["01. Edge & Traffic Layer (Nginx Reverse Proxy + API Gateway + Load Balancer)"]
        Nginx["Nginx Reverse Proxy / TLS / Edge Static Cache (/uploads/blurred/*)"]
        RL["Rate Limiter (limit_req + Redis Token Bucket -> 429)"]
        GW["API Gateway (Auth, RBAC, Quotas, X-Request-ID, Zero-Leakage Guard)"]
        LB["Load Balancer (upstream fynder_api + /health/ready)"]
        Nginx --> RL --> GW --> LB
    end

    User -- "HTTPS /api/v1/* & WSS /ws/*" --> Nginx

    subgraph App["Application Tier (3 Replicas in K8s / Docker)"]
        API1["FastAPI Instance 1 (REST + WS Hub)"]
        API2["FastAPI Instance 2 (REST + WS Hub)"]
        Reg["Service Discovery Registry (Register + Heartbeat TTL + Lookup)"]
        API1 <--> Reg
        API2 <--> Reg
    end

    LB --> API1
    LB --> API2

    subgraph Resilience["Fault Tolerance & Resilience Layer"]
        TO["Timeout Guard (504 / Async Wait)"]
        CB["Circuit Breaker (CLOSED / OPEN / HALF-OPEN)"]
        RT["Retries + Exponential Backoff (Full Jitter)"]
        TO --> CB --> RT
    end

    subgraph External["External Services + Deterministic Fallbacks"]
        Gemini["Gemini Vision + CLIP/DINOv2 (or Sandbox Determinism)"]
        Chain["Polygon Amoy FynderEscrow.sol (or UPI Escrow Fallback)"]
    end

    API1 --> Resilience
    RT --> Gemini
    RT --> Chain

    subgraph DataAsync["Caching, Async Queues, Cron & Storage"]
        Cache["Cache-Aside (Redis / In-Memory TTL+LRU, X-Cache HIT/MISS)"]
        MQ["Message Queue (Redis Streams / asyncio.Queue)"]
        Worker["Background Worker (Deep AI Scan, Anti-Theft, Notifications)"]
        Cron["Cron Jobs (14-Day Auto-Refund Sweep + Venue Analytics Rollup)"]
        DB["SQLite (Default) / PostgreSQL (Prod)"]
        API1 <--> Cache
        API1 --> MQ --> Worker
        Cron --> DB
        Cron --> Cache
        Worker --> DB
        API1 <--> DB
    end
```

---

## 3. Detailed Design for Caching & All 15 System Design Concepts

### A. Caching Architecture (Newly Added Requirement)

1. **Application Cache-Aside (`backend/app/services/cache_service.py`)**:
   - **Backend:** Connects to `REDIS_URL` when configured; transparently falls back to an async-safe bounded `TTLCache` (LRU eviction) in local sandbox mode.
   - **Observability:** Public read endpoints attach `X-Cache: HIT | MISS`, `X-Cache-TTL`, and HTTP `ETag` / `Cache-Control` headers so caching behavior is directly inspectable via browser DevTools, `curl`, and `pytest`.
2. **Scoped Cache Keys, TTLs & Invalidation Matrix**:

| Cache Key Pattern | Stored Data | TTL | Invalidation Trigger | Zero-Leakage Privacy Rule |
| :--- | :--- | :--- | :--- | :--- |
| `fynder:items:found:public:{query_hash}` | Public found-item cards (blurred preview URLs + `found_location` only) | `30s` | `POST /api/v1/items/found`, `POST /api/v1/venue/intake`, claim settlement/handover | **NEVER** stores `found_at`, `created_at`, raw unblurred paths, or finder PII |
| `fynder:items:lost:public:{query_hash}` | Public lost-alert cards & bounty summary | `30s` | `POST /api/v1/items/lost`, `/auto-refund`, `/handover` | Excludes owner private serials, receipts, and travel proofs |
| `fynder:venue:analytics:{venue_id}` | Aggregated Recharts KPIs & fraud alert counts | `60s` | `POST /api/v1/venue/intake`, claim state change, daily Cron rollup | Aggregated metrics only; no personal user data |
| `fynder:ai:ceir:{imei_sha256}` | CEIR stolen-device check boolean/status | `15m` | Manual admin clear or TTL expiry | Keyed strictly by `SHA-256` hash, never plaintext IMEI |
| `fynder:ai:twin:{img_sha256}` | Computed visual embedding / OCR summary | `1h` | TTL expiry | Never caches unblurred image bytes in Redis |
| `fynder:tags:scan:{tag_id}` | Public Smart QR tag recovery status | `5m` | `POST /api/v1/tags/create` or tag status change | Excludes owner phone/email (masked alert ID only) |

3. **Edge & Client Caching**:
   - **Nginx Static Proxy Cache (`infra/nginx/nginx.conf`):** Caches `/uploads/blurred/*` (RAM-blurred public images) with `Cache-Control: public, max-age=86400, immutable` and explicitly denies external HTTP access to `/uploads/private/*` (`403 Forbidden`).
   - **PWA Service Worker (`frontend/public/sw.js`):** Cache-first for static app shell (`index.html`, JS/CSS bundles, `manifest.json`, icons); network-only for authenticated claims, chat, and WebSocket routes.

---

### B. Traffic Management & Networking (`001`, `003`, `004`, `005`)

1. **Rate Limiting (`001/111`)**:
   - **Edge:** Nginx `limit_req_zone $binary_remote_addr zone=api_limit:10m rate=100r/m;` with stricter burst limits on `/api/v1/claims/`.
   - **App Layer (`backend/app/middleware/rate_limiter.py`):** Per-IP and per-user/token sliding-window limiter backed by Redis `INCR`+`EXPIRE` (or in-memory sliding window locally).
   - **Tighter Protection on High-Risk Routes:** `POST /api/v1/claims/verify-match` and `/verify-lockscreen` capped (e.g. `10 req/min` per user/IP) to prevent brute-forcing Tier B declared-contents or OTP codes, returning HTTP `429 Too Many Requests` + `Retry-After`.
2. **Load Balancing (`003/111`)**:
   - Nginx `upstream fynder_api` across replicas using `least_conn` (and `ip_hash` or Redis Pub/Sub coordination for WebSocket paths).
   - Health probes `GET /health/live` (process alive) and `GET /health/ready` (DB + Cache/Queue connectivity) allow Nginx and Kubernetes to pull unhealthy pods out of rotation automatically.
3. **Reverse Proxy (`004/111`)**:
   - Nginx terminates TLS (`443` / `80` dev), handles `X-Forwarded-For`/`X-Real-IP`, upgrades `/api/v1/ws/*` connections (`Upgrade`, `Connection "upgrade"`), serves/caches blurred uploads, and blocks internal endpoints/unblurred files.
4. **API Gateway (`005/111`)**:
   - `backend/app/middleware/gateway.py` acts as the unified service boundary: injects `X-Request-ID`, validates Bearer/Demo role headers (`citizen`, `venue_staff`, `admin`), enforces per-venue SaaS API quotas, normalizes error envelopes (`400`, `401`, `403`, `429`, `504`), and validates the Zero-Leakage response contract.

---

### C. Deployment & Infrastructure (`006`, `007`, `008`)

1. **Docker (`007/111`)**:
   - Multi-stage `backend/Dockerfile` (`python:3.12-slim`, non-root user `fynder`) and `frontend/Dockerfile` (`node:22-alpine` build -> `nginx:alpine`).
   - `docker-compose.yml` running `nginx`, `backend`, `worker`, `frontend`, `redis`, and `postgres` with shared healthchecks and `.env` secret isolation.
2. **Kubernetes (`008/111`)**:
   - Manifests in `infra/k8s/`:
     - `backend-deployment.yaml`: `replicas: 3`, `readinessProbe` (`/health/ready`), `livenessProbe` (`/health/live`), CPU/memory requests & limits.
     - `backend-hpa.yaml`: HorizontalPodAutoscaler (`minReplicas: 2`, `maxReplicas: 10`, target CPU 70%).
     - `worker-deployment.yaml`: Async queue worker pods.
     - `cronjob-auto-refund.yaml`: Scheduled `CronJob` calling the 14-day escrow refund sweep.
     - `ingress.yaml`: Ingress routing + WebSocket timeouts + rate-limit annotations.
3. **CI/CD (`006/111`)**:
   - `.github/workflows/ci-cd.yml` running on `push` / `pull_request` to `main`:
     - **Job 1 (`backend-test`):** Python 3.12 setup -> `ruff check` -> `pytest -v` (all 16 concepts + FYNDER core flows).
     - **Job 2 (`frontend-build`):** Node 22 setup -> `npm ci` -> `npm run build` (Vite PWA).
     - **Job 3 (`contracts-verify`):** Compile `FynderEscrow.sol` via Hardhat.
     - **Job 4 (`docker-and-deploy`):** Build Docker images, validate K8s manifests (`kubectl --dry-run`), tag release for safe rollback on failure.

---

### D. Reliability, Fault Tolerance & Resilience (`009`, `014`, `015`, `016`)

1. **Timeout (`014/111`)**:
   - `backend/app/middleware/timeout.py`: Enforces configurable per-request deadline (returns `504 Gateway Timeout` if exceeded).
   - Outbound service clients (`Gemini Vision`, `Polygon Amoy RPC`, `CEIR`) wrap calls with `asyncio.wait_for(..., timeout=...)`.
   - Frontend `frontend/src/services/api.js` wraps `fetch` with `AbortController` timeout (`8000ms` default, `15000ms` uploads) so UI never hangs indefinitely.
2. **Retries + Exponential Backoff with Full Jitter (`015/111`, `016/111`)**:
   - `backend/app/resilience/retry.py`: Async retry utility `retry_with_backoff(max_attempts=3, base_delay=0.5, max_delay=8.0)`:
     - Retries **only** transient errors (`429`, `502`, `503`, `504`, `TimeoutError`, connection errors).
     - Uses **full jitter**: `sleep = random.uniform(0, min(max_delay, base_delay * (2 ** attempt)))` to avoid thundering herd spikes.
3. **Circuit Breaker (`009/111`)**:
   - `backend/app/resilience/circuit_breaker.py`: Per-dependency state machine (`gemini_vision`, `polygon_rpc`, `ceir_api`) tracking failure counts (`CLOSED` -> `OPEN` after `failure_threshold` failures -> `HALF_OPEN` after `recovery_timeout` -> `CLOSED` on probe success).
   - While `OPEN`, calls bypass the failing external API immediately and execute FYNDER's deterministic sandbox / UPI-escrow fallback cleanly.
   - Circuit breaker states are exposed on `GET /api/v1/system/health` and visible in the Venue SaaS / System Status panel.

---

### E. Asynchronous Processing & Communication (`013`, `015`, `019`, `020`)

1. **Service Discovery (`013/111`)**:
   - `backend/app/services/service_registry.py`: Services (`api-node`, `ai-worker`, `ws-gateway`) register `{service_name, instance_id, host, port, status, last_heartbeat}` on startup and renew heartbeats periodically (Redis TTL keys in LIVE mode; in-memory TTL dict in SANDBOX mode).
   - `GET /api/v1/system/services` resolves healthy instances dynamically; stale instances missing heartbeats are automatically evicted.
2. **Message Queues (`015/111`)**:
   - `backend/app/services/message_queue.py` + `backend/app/worker.py`:
     - FIFO Queue (`Redis` LPUSH/BRPOP or Streams in LIVE mode; `asyncio.Queue` in SANDBOX mode) with retry/dead-letter handling.
     - Producers enqueue: `ai.deep_forensics`, `security.anti_theft_scan`, `smart_tag.scan_alert`, `escrow.settlement_notify`.
     - Async jobs return `202 Accepted` + `job_id`, pollable via `GET /api/v1/jobs/{job_id}` and pushed via WebSocket on completion.
3. **Cron Jobs (`019/111`)**:
   - `backend/app/services/cron_scheduler.py`:
     - **Escrow 14-Day Auto-Refund Sweep:** Periodically finds locked escrows where `expires_at <= utcnow()` and invokes `escrow_service.process_auto_refund()`, guaranteeing 100% owner refund even if no user clicks the endpoint.
     - **Venue Analytics Rollup:** Periodically refreshes aggregated transit/campus KPIs and warms the analytics cache.
     - **Registry & Cache Hygiene:** Prunes expired lockscreen OTP challenges and stale registry entries.
   - Backed by both the in-process async scheduler (local/single-node) and `infra/k8s/cronjob-auto-refund.yaml` (Kubernetes production).
4. **WebSockets (`020/111`)**:
   - `backend/app/routers/ws.py`:
     - `WS /api/v1/ws/claims/{claim_id}`: Real-time bidirectional Masked Chat unlocked **only** after Tier A `PASS` or Tier B (`temporal == PASS` and `score >= 75/100`), plus live Dual-QR handover state broadcasts (`85% Finder / 15% Fynder` confirmation).
     - `WS /api/v1/ws/alerts/{channel_id}`: Real-time anonymous Smart QR scan notifications and Venue SaaS intake/fraud alerts.
     - Uses Redis Pub/Sub fan-out across replicas in LIVE mode and in-memory `ConnectionManager` in SANDBOX mode.

---

## 4. Locked Feature Models, Hybrid Verification & Modal-Driven UI Architecture

> **Locked Design Decisions (`/grill-me` Interview):**
> 1. **Structure:** Modal-driven UI + strict dual-mode models — dedicated interactive modals for every user/staff/observability action, backed by SQLAlchemy ORM + Pydantic v2 schemas.
> 2. **Verification & Queue Flow:** Hybrid Fast-Path + Async Queue — instant Tier A verdict & fast Tier B 5-signal scorecard in the modal (protected by Timeout, Retries + Exponential Backoff, and Circuit Breaker), plus Message Queue worker offloading for deep anti-theft/forensic jobs with live WebSocket completion updates.
> 3. **Escrow & Observability:** Full Dual-Mode Escrow (`Polygon Amoy FynderEscrow.sol` + `UPI-Escrow` sandbox fallback, 85/15 split), 14-day Cron auto-refund with a **Simulate Expiry** demo button in the Handover Modal, plus a dedicated **System Health & Cache Inspector Modal**.

### A. Strict Dual-Mode Data Models (SQLAlchemy ORM + Pydantic v2 Schemas)

Every model enforces **Zero-Leakage Privacy** and **LIVE / SANDBOX dual-mode parity** via `backend/app/models.py` (SQLAlchemy) and `backend/app/schemas.py` (Pydantic v2):

| Entity / ORM Table | Core Columns | Strict Pydantic v2 Input / Output Contract | Privacy & Dual-Mode Invariant |
| :--- | :--- | :--- | :--- |
| **`User`** (`users`) | `id`, `role` (`citizen \| venue_staff \| admin`), `display_alias`, `masked_contact`, `digilocker_verified`, `wallet_address`, `venue_id`, `created_at` | `UserProfileOut` exposes only `id`, `role`, `display_alias`, `digilocker_verified`, `venue_id` | Never exposes raw phone/email/government ID number |
| **`LostPost`** (`lost_posts`) | `id`, `owner_id`, `title`, `category`, `description`, `lost_location`, `lost_at`, `reward_inr`, `escrow_mode` (`web3 \| upi_escrow`), `serial_hash_sha256`, `lockscreen_otp`, `id_last4_hash`, `declared_contents`, `travel_proof_path`, `prior_photo_path`, `receipt_path`, `smart_tag_id`, `status`, `created_at` | `LostPostCreate` (multipart/Pydantic validation) -> `LostPostPublicOut` (strips `serial_hash_sha256`, `lockscreen_otp`, `id_last4_hash`, `declared_contents`, and private file paths) | Owner proof secrets remain server-only for matching |
| **`FoundPost`** (`found_posts`) | `id`, `finder_id`, `venue_id`, `category`, `found_location`, `blurred_exterior_url`, `private_exterior_path`, `private_interior_path`, `found_at`, `exif_datetime_original`, `exif_metadata_json`, `anti_theft_status`, `status`, `created_at` | `FoundPostCreate` accepts **ONLY** `exterior_photo`, optional `interior_photo`, `found_location`, `category`, `venue_id`. `FoundPostPublicOut` exposes **ONLY** `id`, `category`, `found_location`, `blurred_exterior_url`, `venue_id`, `status`, `anti_theft_status` | **Zero-Leakage Contract:** `found_at`, `created_at`, `exif_datetime_original`, `private_*_path`, and finder PII are **NEVER** serialized to public endpoints or caches |
| **`ClaimVerification`** (`claim_verifications`) | `id`, `lost_post_id`, `found_post_id`, `claimant_id`, `verification_tier` (`tier_a \| tier_b`), `tier_a_method`, `tier_a_passed`, `temporal_gate_passed`, `interior_score` (`0..35`), `visual_twin_score` (`0..25`), `travel_ocr_score` (`0..20`), `receipt_ocr_score` (`0..20`), `total_score` (`0..100`), `scorecard_json`, `chat_unlocked`, `handover_token`, `dual_qr_owner_scanned`, `dual_qr_finder_scanned`, `execution_mode` (`live \| sandbox`), `deep_forensic_job_id`, `status` | `VerifyMatchRequest`, `VerifyLockscreenRequest`, `ClaimScorecardOut` (includes `execution_mode`, `tier_a_result`, `tier_b_breakdown`, `chat_unlocked`, `deep_forensic_job_id`, `handover_ready`) | `chat_unlocked` flips `true` ONLY when `tier_a_passed == true` OR (`temporal_gate_passed == true` AND `total_score >= 75`) |
| **`EscrowTx`** (`escrow_txs`) | `id`, `claim_id`, `lost_post_id`, `escrow_mode` (`web3 \| upi_escrow`), `item_id_bytes32`, `amount_inr`, `amount_wei`, `finder_share_inr` (`85%`), `platform_fee_inr` (`15%`), `tx_hash`, `handover_hash`, `status` (`locked \| released \| refunded`), `locked_at`, `expires_at` (`+14 days`), `settled_at`, `auto_expired` | `EscrowStatusOut` (`mode`, `status`, `amount_inr`, `finder_share_inr`, `platform_fee_inr`, `expires_at`, `seconds_remaining`, `tx_hash`, `handover_hash`, `auto_expired`) | Dual-mode parity: Polygon Amoy `FynderEscrow.sol` when configured, deterministic `UPI-Escrow` ledger otherwise; always 85/15 split & 14-day auto-refund |
| **`SmartTag`** (`smart_tags`) | `tag_id`, `owner_id`, `item_label`, `category`, `owner_hash`, `scan_count`, `last_scan_location`, `status`, `created_at` | `SmartTagCreate`, `SmartTagPublicScanOut` (masked alert ID + item label only; no owner phone/email) | Anonymous scan emits real-time WS alert without leaking owner identity |
| **`Venue` & `VenueIntakeRecord`** | `id`, `name`, `venue_type` (`metro \| railway \| campus \| mall`), `api_quota_rpm`, `monthly_recovered_count`, `bounty_volume_inr`, `fraud_alerts_count` | `VenueIntakeCreate`, `VenueAnalyticsOut` | Multi-tenant RBAC (`venue_staff` / `admin`) + gateway API quota |
| **`AsyncJob` & `ChatMessage`** | `job_id`, `job_type`, `status` (`queued \| processing \| completed \| failed \| dead_letter`), `payload_json`, `result_json`, `attempts`; `ChatMessage` (`claim_id`, `sender_role`, `sender_alias`, `body`, `sent_at`) | `AsyncJobOut`, `ChatMessageOut` | Backs async queue tracking (`202 Accepted`) and gated WS masked chat |

### B. 7 Dedicated Interactive UI Modals (`frontend/src/components/modals/`)

Every core workflow runs in a focused, high-contrast modal over the 4-tab workspace shell:

| # | Modal Component | Triggered From | Responsibilities, Inputs & Backend Endpoints |
| :-: | :--- | :--- | :--- |
| 1 | **`LostAlertModal.jsx`** | Top CTA / Feed tab (`Report Lost + Lock Reward`) | Owner enters title, category, `lost_location`, exact `lost_at`, optional Tier A proofs (Lockscreen OTP generator, Serial/IMEI, DigiLocker last-4, Smart Tag ID) or Tier B proofs (Prior Photo, Travel Proof, Receipt, Declared Interior Contents), sets voluntary `₹` reward, picks `web3` or `upi_escrow`, previews 85%/15% split + 14-day refund window -> `POST /api/v1/items/lost` |
| 2 | **`FoundUploadModal.jsx`** | Top CTA / Feed tab (`Report Found (Zero-Leakage)`) | Enforces zero-leakage UI: **ONLY** `exterior_photo` (required), optional private `interior_photo`, `found_location`, category, and optional `venue_id`. Zero description box, zero finder questions, explicit hidden-timestamp notice -> `POST /api/v1/items/found` (returns RAM-blurred URL + queued `anti_theft_scan` job ID) |
| 3 | **`VerificationChatModal.jsx`** | Feed / Claim cards (`Verify & Chat`) | Hybrid Fast-Path + Async Queue scorecard: displays instant Tier A deterministic badge OR Tier B 5-signal breakdown (Temporal Gate Hard Pass/Fail, Interior `/35`, Visual Twin `/25`, Travel OCR `/20`, Receipt OCR `/20`, Total `/100`), Retry/Circuit-Breaker status pill, live `deep_forensics` worker badge updated via WS, and gated **WS Masked Chat** (`WS /api/v1/ws/claims/{claim_id}`) for meetup coordination |
| 4 | **`DualQrHandoverModal.jsx`** | Claim modal / Escrow cards (`Dual-QR Handover`) | Displays Owner Handover QR & Finder Confirm QR / scan trigger, live **14-day Escrow Refund Countdown**, **"Simulate Expiry (14-Day Auto-Refund)"** demo button (`POST /api/v1/claims/{item_id}/auto-refund?simulate_expiry=true`), and atomic **85% Finder / 15% Fynder** settlement receipt + zero-PII `handoverHash` -> `POST /api/v1/claims/{claim_id}/handover` |
| 5 | **`SmartTagStudioModal.jsx`** | Smart Tags tab (`Create / Scan QR Tag`) | Generates printable FYNDER Smart QR sticker (`POST /api/v1/tags/create`), renders QR SVG/preview, and provides **"Simulate Anonymous Scan-to-Alert"** (`GET /api/v1/tags/scan/{tag_id}`) pushing live WebSocket alert to `WS /api/v1/ws/alerts/{channel_id}` |
| 6 | **`VenueIntakeModal.jsx`** | Venue SaaS Desk (`15s Counter Intake`) | Rapid `venue_staff` 1-photo + station/bay intake (`POST /api/v1/venue/intake`), automatically running RAM PII blur, invalidating `fynder:items:found:public` + `fynder:venue:analytics` caches, and queuing anti-theft scan |
| 7 | **`SystemInspectorModal.jsx`** | Header Status Pill (`System & Cache Inspector`) | Live observability drawer/modal backed by `GET /api/v1/system/health`, `GET /api/v1/system/services`, `GET /api/v1/system/resilience`, `POST /api/v1/system/cron/run`, and `api.js` telemetry: displays live `X-Cache: HIT \| MISS` log & hit rate, Rate Limit quotas + `429` burst test action, Circuit Breaker states (`gemini_vision`, `polygon_rpc`, `ceir_api`), Service Discovery active heartbeats/TTLs, Message Queue depth/DLQ, and 14-day Cron Auto-Refund sweep status + manual run trigger |

### C. Hybrid Fast-Path + Async Queue Verification Flow

```mermaid
sequenceDiagram
    autonumber
    participant UI as VerificationChatModal (PWA)
    participant GW as API Gateway + Rate Limiter + Timeout
    participant AI as Fast-Path Verifier (CB + Retry + Exp Backoff)
    participant MQ as Message Queue (Redis / asyncio.Queue)
    participant WK as Background Worker
    participant WS as WebSocket Hub

    UI->>GW: POST /api/v1/claims/verify-match (or /verify-lockscreen)
    GW->>AI: Enforce 10r/m limit & 8s request timeout
    AI->>AI: Run Tier A proof OR Tier B 5-signal fast scorecard (<= 8s, with CB + Jitter Retry)
    AI->>MQ: Enqueue deep job (ai.deep_forensics + security.anti_theft_scan)
    AI-->>UI: 200 OK {tier, scorecard, chat_unlocked, deep_forensic_job_id}
    Note over UI: Modal immediately renders Tier A/B scorecard & unlocks WS Masked Chat if verified
    MQ->>WK: Dequeue job (FIFO + retry/DLQ on failure)
    WK->>WK: Run deep anti-theft / visual-twin forensic cross-check
    WK->>WS: Publish job completion event
    WS-->>UI: Push live forensic badge update into open modal
```

---

## 5. Target Monorepo File Layout (`D:\FYNDER`)

```text
D:\FYNDER\
├── FYNDER.md                              # Base spec (copied)
├── IMPLEMENTATION_PLAN.md                 # This verified architecture & plan
├── .env.example
├── .dockerignore
├── docker-compose.yml                     # nginx, backend, worker, frontend, redis, postgres
├── README.md
├── .github/
│   └── workflows/
│       └── ci-cd.yml                      # CI/CD: ruff + pytest + vite build + hardhat + docker
├── infra/
│   ├── nginx/
│   │   ├── .dockerignore
│   │   ├── Dockerfile
│   │   └── nginx.conf                     # Reverse Proxy, API Gateway edge, LB, Rate Limit, Edge Cache, WS Upgrade
│   └── k8s/
│       ├── namespace.yaml
│       ├── configmap.yaml
│       ├── secret.example.yaml
│       ├── backend-deployment.yaml        # 3 replicas + liveness/readiness probes (numeric UID 10001)
│       ├── backend-hpa.yaml               # Pod autoscaling
│       ├── backend-service.yaml           # ClusterIP service discovery & LB
│       ├── worker-deployment.yaml         # Queue worker pods (numeric UID 10001)
│       ├── cronjob-auto-refund.yaml       # Scheduled 14-day escrow refund CronJob
│       ├── frontend-deployment.yaml
│       ├── redis-statefulset.yaml
│       ├── postgres-statefulset.yaml
│       └── ingress.yaml                   # Split API (15s/100rpm), Claims (10rpm), WS (3600s) Ingresses + server-snippet block
├── contracts/
│   ├── package.json
│   ├── hardhat.config.js
│   ├── contracts/
│   │   ├── FynderEscrow.sol               # 85/15 split + 14-day auto-refund + handoverHash + nonReentrant
│   │   └── mocks/ReentrantAttacker.sol    # Hardhat reentrancy test harness
│   ├── scripts/deploy.js
│   └── test/FynderEscrow.test.js          # Hardhat unit tests for 85/15 split, 14-day auto-refund & reentrancy
├── backend/
│   ├── .dockerignore
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py                        # FastAPI lifespan (registry, cron, worker, seed)
│   │   ├── config.py                      # Env flags (LIVE/SANDBOX for AI, Web3, Redis, DB)
│   │   ├── database.py                    # SQLite default / PostgreSQL override
│   │   ├── models.py                      # SQLAlchemy ORM models
│   │   ├── schemas.py                     # Strict Pydantic v2 dual-mode & zero-leakage schemas
│   │   ├── data/items_seed.json           # Seeded Chennai Metro, Railway & College demo data
│   │   ├── middleware/
│   │   │   ├── gateway.py                 # Auth/RBAC, quotas, X-Request-ID, zero-leakage sanitizer
│   │   │   ├── rate_limiter.py            # Per-IP/user/route rate limit -> HTTP 429
│   │   │   └── timeout.py                 # Request deadline enforcement -> HTTP 504
│   │   ├── resilience/
│   │   │   ├── circuit_breaker.py         # CLOSED / OPEN / HALF-OPEN state machine
│   │   │   └── retry.py                   # Retries + Exponential Backoff with Full Jitter
│   │   ├── services/
│   │   │   ├── cache_service.py           # Cache-Aside (Redis + TTL/LRU fallback, ETag, X-Cache)
│   │   │   ├── message_queue.py           # Async FIFO Queue (Redis / asyncio.Queue fallback)
│   │   │   ├── cron_scheduler.py          # 14-day refund sweep + analytics rollup + cleanup
│   │   │   ├── service_registry.py        # Register + Heartbeat TTL + Discovery lookup
│   │   │   ├── ai_verification_service.py # Tier A + Tier B + RAM-only OpenCV/Pillow PII Blur
│   │   │   └── escrow_service.py          # Web3 / UPI-escrow + 85/15 split + 14-day auto-refund
│   │   ├── worker.py                      # Queue consumer + background job status updater
│   │   └── routers/
│   │       ├── items.py                   # /lost, /found (strict hidden found_at/created_at)
│   │       ├── claims.py                  # /verify-match, /verify-lockscreen, /handover, /auto-refund
│   │       ├── smart_tags.py              # /tags/create, /tags/scan/{tag_id}
│   │       ├── venue_saas.py              # /venue/intake, /venue/analytics (cached)
│   │       ├── ws.py                      # WebSockets: /ws/claims/{id}, /ws/alerts/{channel}
│   │       └── system.py                  # /health/live, /health/ready, /system/health, /system/services, /system/resilience, /system/cron/run, /jobs/{id}
│   └── tests/
│       ├── test_api.py                    # FYNDER domain + zero-leakage + escrow tests
│       └── test_system_design.py          # Dedicated verification for all 16 concepts
└── frontend/
    ├── .dockerignore
    ├── Dockerfile
    ├── package.json
    ├── public/
    │   ├── manifest.json                  # Installable Mobile PWA
    │   └── sw.js                          # Static shell caching Service Worker
    └── src/
        ├── App.jsx                        # 4 domain tabs + header System Inspector trigger + modal state manager
        ├── services/
        │   ├── api.js                     # Fetch/AbortController timeout, idempotent GET retry, X-Cache telemetry store
        │   └── ws.js                      # Auto-reconnecting WebSocket client (backoff + jitter)
        └── components/
            ├── FeedAndRadar.jsx           # Lost/Found feed cards + triggers LostAlertModal & FoundUploadModal
            ├── ClaimEscrowFlow.jsx        # Active claims/escrows overview + triggers VerificationChatModal & DualQrHandoverModal
            ├── SmartTagStudio.jsx         # Registered QR tags list + triggers SmartTagStudioModal
            ├── VenueSaasDesk.jsx          # CMRL/Campus cached Recharts KPIs + triggers VenueIntakeModal
            └── modals/
                ├── LostAlertModal.jsx         # Modal 1: Lost Alert + Proofs + Dual-Mode Escrow Lock
                ├── FoundUploadModal.jsx       # Modal 2: Zero-Leakage Found Upload (photo+loc only)
                ├── VerificationChatModal.jsx  # Modal 3: Hybrid Tier A/B Scorecard + WS Job Status + Masked Chat
                ├── DualQrHandoverModal.jsx    # Modal 4: Dual-QR Handover + 14-Day Countdown + Simulate Expiry
                ├── SmartTagStudioModal.jsx    # Modal 5: Smart QR Tag Generator + Anonymous Scan Simulator
                ├── VenueIntakeModal.jsx       # Modal 6: 15-Second Metro/Campus 1-Photo Intake
                └── SystemInspectorModal.jsx   # Modal 7: Live X-Cache, Rate Limit, Circuit Breaker, Registry & Cron/Queue Inspector
```

---

## 6. Move-by-Move Execution & Verification Plan

1. **Move 1 — Batch 1 (Infra, Edge & Smart Contract) — COMPLETED:**
   - Updated `IMPLEMENTATION_PLAN.md` with locked Feature Models & 7 UI Modals.
   - Built monorepo skeleton, `.env.example`, `.dockerignore`, `README.md`, Dockerfiles + `docker-compose.yml`, Nginx Reverse Proxy/API Gateway/LB/Rate Limit/Edge Cache config, Kubernetes manifests (`infra/k8s/`), GitHub Actions `.github/workflows/ci-cd.yml`, and `/contracts` (`FynderEscrow.sol`, Hardhat config, `package.json`, `deploy.js`, `FynderEscrow.test.js`).
   - Validated Batch 1 (`docker compose config`, Hardhat 6/6 passing, YAML checks).
2. **Move 2 — Batch 2 (Backend Core, Pydantic v2 Models & All 16 System Design Modules) — COMPLETED:**
   - Implemented FastAPI routers, SQLAlchemy + Pydantic v2 dual-mode schemas, 2-Tier Hybrid AI Verification + RAM-only PII Blur, Dual-Mode Escrow (85/15 + 14-day refund), Caching, Rate Limiting, Timeout, Retries + Exponential Backoff, Circuit Breaker, Message Queue + Worker, Cron Jobs, Service Discovery, API Gateway middleware, and WebSockets (`25/25 pytest` + `ruff` clean).
3. **Move 3 — Batch 3 (React 18 Modal-Driven PWA Frontend) — COMPLETED:**
   - Built the 4-tab FYNDER PWA shell + all 7 interactive Modals (`LostAlertModal`, `FoundUploadModal`, `VerificationChatModal`, `DualQrHandoverModal`, `SmartTagStudioModal`, `VenueIntakeModal`, `SystemInspectorModal`) with `AbortController` timeouts, WS reconnects, PWA service worker shell cache, and live `X-Cache` / Circuit Breaker / Service Registry visibility (`8/8 node --test`, `eslint`, `vite build`).
4. **Move 4 — Batch 4 (Automated Full-Stack & Live Browser Verification) — COMPLETED:**
   - Verified `pytest` (`25/25`), `ruff check`, `npx hardhat test` (`6/6`), `npm test` (`8/8`), `npm run lint`, `npm run build`, `docker compose config --quiet`, YAML parsing across all 14 K8s/Compose/CI files, and live end-to-end browser QA on `http://localhost:5173` (all 4 tabs, 7 modals, live `X-Cache: HIT` probe, Tier A & Tier B scorecards, WS Masked Chat, Smart QR live alerts, Venue SaaS RBAC & Recharts, 14-day Simulate Expiry auto-refund, and Cron sweep).
