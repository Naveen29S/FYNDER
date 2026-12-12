# FYNDER — Zero-Leakage AI Verification & Escrow-Protected Lost & Found Network

**FYNDER** is a zero-leakage lost-and-found recovery platform and B2B transit/campus SaaS network combining **Category-Adaptive 2-Tier AI Verification**, **Dual-Mode Escrow** (`Polygon Amoy FynderEscrow.sol` + `UPI-Escrow` sandbox fallback with 85% Finder / 15% Fynder split and 14-day auto-refund), **RAM-only Auto-PII Blurring**, and **16 production system design patterns**.

> **Build Status:**
> - **Move 1 (Batch 1 — Infra, Edge & Smart Contract):** Implemented & validated (`.env.example`, `docker-compose.yml`, Nginx Reverse Proxy/LB/Gateway/Edge Cache, Kubernetes `infra/k8s/`, GitHub Actions CI/CD, and `contracts/FynderEscrow.sol` + Hardhat `6/6` tests passing).
> - **Move 2 (Batch 2 — FastAPI Backend & 16 System Design Modules):** Implemented & verified (`ruff check`, `pytest` `25/25` passing covering FYNDER domain logic + all 16 system design concepts).
> - **Move 3 (Batch 3 — Modal-Driven React 18 PWA):** Implemented & verified (`npm test` `8/8`, `npm run lint`, `npm run build`).
> - **Move 4 (Batch 4 — Full-Stack & Live Browser Verification):** Verified live (`uvicorn` + `vite` at `http://localhost:5173`) across all 4 tabs, 7 modals, `X-Cache: HIT/MISS` telemetry, WS Masked Chat, Smart QR live push, Venue SaaS RBAC/Recharts, 14-day Simulate Expiry auto-refund, and Cron sweep.

---

## Core Architecture & Features

- **Zero-Leakage Finder Uploads:** Finders upload **only** photo(s) + found location. `found_at` and `created_at` are strictly omitted from public APIs (`GET /api/v1/items/found`) and edge/Redis caches; unblurred images and private interiors stay off public routes (`403 Forbidden` at Nginx `/uploads/private/`).
- **Hybrid 2-Tier Verification + Async Queue:**
  - **Tier A (100% Deterministic):** Live Lockscreen OTP (`FYN-XXXX`), SHA-256 Serial/IMEI + CEIR check, Wallet/ID masked-4-digit + DigiLocker, Pre-registered Smart QR Tag.
  - **Tier B (5-Signal Forensics, Threshold >= 75/100):** Hidden Temporal Causality Gate (Hard Pass/Fail), Interior Vision Match (`0–35`), CLIP+DINOv2 Visual Twin (`0–25`), Travel/Presence OCR (`0–20`), Purchase Receipt OCR (`0–20`).
  - Fast-path scorecard executes under Timeout + Retries (Exponential Backoff with Full Jitter) + Circuit Breaker guards, while `ai.deep_forensics` and `security.anti_theft_scan` run asynchronously via the Message Queue worker and push live completion badges over WebSockets.
- **Dual-Mode Escrow (`85% Finder / 15% Fynder` + 14-Day Auto-Refund):**
  - On-chain Solidity contract [`contracts/contracts/FynderEscrow.sol`](contracts/contracts/FynderEscrow.sol) on Polygon Amoy (`^0.8.20`) with deterministic `UPI-Escrow` sandbox fallback.
  - Scheduled 14-day auto-refund sweep (`CronJob` / in-process scheduler) plus a live **Simulate Expiry** demo button in the Dual-QR Handover Modal.
- **7 Interactive Modals:** Lost Alert + Escrow Lock, Zero-Leakage Found Upload, Tier A/B Forensic Scorecard + WS Masked Chat, Dual-QR Handover, Smart QR Tag Studio, 15s Venue Intake, and Live System Health & Cache/Resilience Inspector (`X-Cache` HIT/MISS, Rate Limits, Circuit Breakers, Service Discovery heartbeats, Cron/Queue status).

---

## Monorepo Layout

```text
FYNDER/
├── FYNDER.md                   # Master domain specification
├── IMPLEMENTATION_PLAN.md      # 16-concept system design + modal/model blueprint
├── .env.example                # Dual-mode LIVE / SANDBOX config
├── docker-compose.yml          # Nginx + Backend + Worker + Frontend + Redis + Postgres
├── .github/workflows/ci-cd.yml # Lint, pytest, Vite build, Hardhat compile/test, Docker/K8s
├── infra/
│   ├── nginx/                  # Reverse Proxy, API Gateway, LB, Rate Limit, Edge Cache, WS
│   └── k8s/                    # Production Kubernetes manifests + HPA + CronJob + Ingress
├── contracts/                  # FynderEscrow.sol + Hardhat config + deploy & unit tests
├── backend/                    # FastAPI backend, 2-tier AI verifier, escrow & 16 system design modules
└── frontend/                   # React 18 Vite PWA (4 tabs, 7 interactive modals) + multi-stage Dockerfile
```

---

## Quickstart (Batch 1 — Smart Contracts & Infra)

### 1. Compile & Test Smart Contract (`FynderEscrow.sol`)

```bash
cd contracts
npm install
npx hardhat compile
npx hardhat test
```

Deploy to local Hardhat or Polygon Amoy (configured via root `.env`):

```bash
npx hardhat run scripts/deploy.js --network hardhat
# Or for Polygon Amoy:
# npx hardhat run scripts/deploy.js --network polygonAmoy
```

### 2. Validate Docker Compose, Nginx & Kubernetes Manifests

```bash
cp .env.example .env
docker compose config
# Validate Nginx edge config inside built image:
docker build -t fynder-nginx:local ./infra/nginx
docker run --rm --add-host backend:127.0.0.1 --add-host frontend:127.0.0.1 --entrypoint nginx fynder-nginx:local -t
# Against a configured Kubernetes cluster:
kubectl apply --dry-run=client -f infra/k8s/
# Offline schema validation (no cluster required):
kubeconform -strict -summary infra/k8s/
```

### 3. Run & Test FastAPI Backend (Batch 2 — Sandbox Mode)

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt ruff pytest
ruff check app tests
python -m pytest -v tests
uvicorn app.main:app --reload --port 8000
```

### 4. Run & Test React 18 Vite PWA Frontend (Batch 3)

```bash
cd frontend
npm install
npm test
npm run lint
npm run build
npm run dev -- --port 5173
```
