# FYNDER — Zero-Leakage AI Verification & Escrow-Protected Lost & Found Network

**FYNDER** is a zero-leakage lost-and-found recovery platform and B2B transit/campus SaaS network combining **Category-Adaptive 2-Tier AI Verification**, **Dual-Mode Escrow** (`Polygon Amoy FynderEscrow.sol` + `UPI-Escrow` sandbox fallback with 85% Finder / 15% Fynder split and 14-day auto-refund), **RAM-only Auto-PII Blurring**, **Commercial Venue SaaS**, **Firebase Auth/Firestore/Storage**, and **16 production system design patterns**.

---

## First-Try Quickstart (`git clone` -> run)

Works out-of-the-box in zero-config **Sandbox Mode** (SQLite + deterministic AI/escrow fallbacks — no API keys required):

### Windows (PowerShell)

```powershell
git clone https://github.com/Naveen29S/FYNDER.git
cd FYNDER
.\scripts\setup.ps1
.\scripts\start.ps1
```

### macOS / Linux

```bash
git clone https://github.com/Naveen29S/FYNDER.git
cd FYNDER
chmod +x scripts/setup.sh scripts/start.sh
./scripts/setup.sh
./scripts/start.sh
```

- **Frontend PWA:** `http://127.0.0.1:5174`
- **Backend API & Docs:** `http://127.0.0.1:8001/docs` (health: `/healthz`)

### Prerequisites (for Open-Source Contributors & Local Users)
- **Git**
- **Python 3.11+** (`python --version`)
- **Node.js 18+** and **npm** (`node --version`)
- *(Optional)* **Docker Desktop** if running the full container stack (`docker compose up --build`)

### Manual Setup (Step-by-Step)
If you prefer to set up each service manually instead of using `scripts/setup.*`:

```bash
# 1. Clone & copy environment templates
git clone https://github.com/Naveen29S/FYNDER.git
cd FYNDER
cp .env.example .env
cp frontend/.env.example frontend/.env

# 2. Backend (FastAPI)
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload

# 3. Frontend (in a new terminal)
cd frontend
npm ci
npm run dev -- --host 127.0.0.1 --port 5174
```

### Optional Integrations (`.env` / `frontend/.env`)
FYNDER runs 100% locally in **Sandbox Mode** with zero API keys. To enable live cloud services, fill in the optional keys in `.env` and `frontend/.env`:
- **Firebase Auth / Firestore / Storage:** `VITE_FIREBASE_*` + `FIREBASE_SERVICE_ACCOUNT_JSON`
- **Polygon Amoy Web3 Escrow:** `POLYGON_AMOY_RPC_URL`, `ESCROW_CONTRACT_ADDRESS`, `VITE_ESCROW_CONTRACT_ADDRESS`
- **Gemini AI Vision / OCR:** `GEMINI_API_KEY`
- **Google Maps:** `GOOGLE_MAPS_API_KEY`

---

## Key Capabilities

- **Zero-Leakage Finder Uploads:** Finders upload **only** photo(s) + found location. `found_at`, `internal_exif_at`, `created_at`, and private image paths are strictly omitted from public APIs (`GET /api/v1/items/found`) and caches; `/uploads/private/` returns `403 Forbidden`.
- **Hybrid 2-Tier Verification + AI Auto-Match:**
  - **Tier A (Deterministic):** Live Lockscreen OTP (`FYN-XXXX`), SHA-256 Serial/IMEI + CEIR check, Wallet/ID masked-4-digit + DigiLocker, Pre-registered Smart QR Tag.
  - **Tier B (5-Signal Forensics, Threshold >= 75/100):** Temporal Causality Gate, Interior Vision Match (`0–35`), Visual Twin (`0–25`), Travel/Presence OCR (`0–20`), Purchase Receipt OCR (`0–20`).
  - **AI Suggested Matches:** `GET /api/v1/items/matches` scores Lost <-> Found candidates (`>= 40%`) for 1-click verification.
- **Dual-Mode Escrow (`85% Finder / 15% Fynder` + 14-Day Auto-Refund):**
  - Hardened [`contracts/contracts/FynderEscrow.sol`](contracts/contracts/FynderEscrow.sol) on Polygon Amoy (`nonReentrant`, `.call`, `releaseBountyViaProxy`, `Pausable` keeping refunds unblocked) + MetaMask EIP-1193 wallet integration (`web3Wallet.js`) + `UPI-Escrow` sandbox fallback.
- **Safe-Drop Hubs, Proxy Pickup QR & Custody Receipt PDF:** Interactive Leaflet Safe-Drop map, delegated inter-city proxy QR tokens, offline IndexedDB queue, disputes queue, and downloadable Custody Receipt PDFs.
- **Commercial Venue SaaS:** Plans (`Starter ₹0/mo`, `Transit Hub Pro ₹2,499/mo`, `Enterprise Airport ₹9,999/mo`), partner onboarding (`/api/v1/saas/onboard`), live B2B MRR + 15% B2C commission telemetry (`/api/v1/saas/revenue`), printable shelf QR sheets, bulk photo intake, and CSV export.

---

## Monorepo Layout

```text
FYNDER/
├── .env.example                # Root env template (Sandbox, Firebase, Polygon, Gemini)
├── api/index.py                # Vercel Python serverless entrypoint (exports backend app)
├── requirements.txt            # Root Python dependencies for Vercel Serverless
├── vercel.json                 # Vercel full-stack config (/api/* -> Python, /* -> Vite SPA)
├── firebase.json               # Firebase Firestore + Storage rules config
├── storage.rules               # Zero-Leakage Firebase Storage rules
├── render.yaml                 # Render Blueprint (fynder-backend + fynder-postgres)
├── docker-compose.yml          # Full dev stack (Nginx, Backend, Worker, Frontend, Redis, Postgres)
├── docker-compose.prod.yml     # Lean prod stack (Postgres 16, Backend /healthz, Frontend Nginx)
├── scripts/                    # setup.ps1 / setup.sh & start.ps1 / start.sh
├── contracts/                  # Hardened FynderEscrow.sol + Hardhat config & tests
├── backend/                    # FastAPI API, AI verifier, escrow, auth, SaaS, Firestore bridge
└── frontend/                   # React 18 Vite PWA (3D WebGL, Leaflet map, Firebase & Web3)
```

---

## Manual Verification Commands

```bash
# Smart Contracts (Hardhat)
cd contracts && npm ci && npx hardhat compile && npx hardhat test

# Backend (FastAPI + Ruff + Pytest)
cd backend
.\.venv\Scripts\python.exe -m ruff check app tests   # Linux/macOS: ./.venv/bin/python -m ruff check app tests
.\.venv\Scripts\python.exe -m pytest -v             # Linux/macOS: ./.venv/bin/python -m pytest -v

# Frontend (React 18 + Vite + ESLint)
cd frontend && npm ci && npm test && npx eslint src --max-warnings 0 && npm run build
```

---

## Cloud Deployment (Vercel + Firebase + Web3)

### 1. Vercel Full-Stack (`vercel.json` + `api/index.py`)

1. Import `Naveen29S/FYNDER` into Vercel. [`vercel.json`](vercel.json) builds `frontend/` into `frontend/dist`, routes `/api/(.*)` to [`api/index.py`](api/index.py) using root [`requirements.txt`](requirements.txt), and rewrites `/(.*)` to `/index.html` with security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`).
2. Set environment variables in Vercel Project Settings:
   - Backend: `ENVIRONMENT=live`, `APP_ENV=production`, `ENABLE_DEMO_SEED=false`, `DATABASE_URL`, `JWT_SIGNING_KEY`, `GATEWAY_API_SECRET`, `GEMINI_API_KEY` (optional), `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`.
   - Frontend: `VITE_API_BASE_URL=/api/v1`, `VITE_FIREBASE_*`, `VITE_ESCROW_CONTRACT_ADDRESS`.

### 2. Firebase (Auth, Firestore & Zero-Leakage Storage)

1. Create a Firebase project and enable **Google Sign-In** (Authentication), **Firestore**, and **Storage**.
2. Deploy Storage & Firestore rules from repo root:
   ```bash
   firebase deploy --only storage,firestore
   ```
   [`storage.rules`](storage.rules) enforces zero-leakage: `found-blurred/` is public read-only, `found-private/` blocks all client reads/writes, and `receipts/` allows authenticated reads only.
3. Add `VITE_FIREBASE_*` keys to `frontend/.env` (or Vercel) and `FIREBASE_PROJECT_ID` / `FIREBASE_SERVICE_ACCOUNT_JSON` to `.env` (or Vercel).

### 3. Polygon Amoy Web3 Escrow (`FynderEscrow.sol`)

1. Deploy `FynderEscrow.sol` to Polygon Amoy (`chainId: 80002`):
   ```bash
   cd contracts
   npx hardhat run scripts/deploy.js --network polygonAmoy
   ```
2. Set `FYNDER_ESCROW_CONTRACT_ADDRESS` (backend) and `VITE_ESCROW_CONTRACT_ADDRESS` (frontend) to the deployed contract address. Users with MetaMask on Polygon Amoy can lock and release bounties on-chain directly from the UI.

### 4. Alternative: Docker Compose Prod or Render

- **Docker Compose:** `cp .env.example .env && docker compose -f docker-compose.prod.yml up --build -d`
- **Render:** Create a Blueprint from [`render.yaml`](render.yaml) (`fynder-backend` + `fynder-postgres`).
