# FYNDER v2.0 — Autonomous Swarm Upgrade & Production Redesign Plan (`FYNDER_UPGRADE_SWARM_PLAN.md`)

> **How to Run in Google Antigravity (Single-Shot Swarm Execution):**
> Place this file (`FYNDER_UPGRADE_SWARM_PLAN.md`) in your `fynder/` workspace root alongside `FYNDER.md`, then copy-paste **only** the Single-Shot Swarm Kickoff Prompt in Section 0 into Google Antigravity Agent Manager. Antigravity will execute all 6 Swarm Waves sequentially and in parallel with mandatory safety gates—no manual step-by-step pasting required.

---

## 0. Single-Shot Antigravity Swarm Kickoff Prompt (Copy-Paste Once)

```text
You are the Lead Swarm Orchestrator upgrading the existing FYNDER repository (`fynder/`) from v1.0 to FYNDER v2.0 Production Release strictly according to `FYNDER_UPGRADE_SWARM_PLAN.md`.

EXECUTION PROTOCOL (MANDATORY):
1. Read `FYNDER_UPGRADE_SWARM_PLAN.md` and inspect the existing workspace files (`backend/`, `frontend/`, `contracts/`, `docker-compose.yml`) before writing a single line of code.
2. Create a safety checkpoint branch (`git checkout -b feat/fynder-v2-upgrade` if git is initialized) so no working v1.0 code is lost.
3. ZERO FEATURE REMOVAL RULE: Preserve 100% of existing FYNDER v1.0 features, endpoints, privacy invariants, and smart-contract rules. Upgrade every existing modal/view and add every v2.0 capability defined in this plan.
4. Execute using Antigravity Swarm Action across Waves 1 through 6 in order, spawning the designated specialized agents concurrently within each wave where dependencies allow:
   - Wave 1 (Parallel): [Agent-Arch-Audit] + [Agent-Design-System] + [Agent-Contracts-Hardening]
   - Wave 2 (Parallel): [Agent-Backend-Core] + [Agent-AI-Forensics] + [Agent-Resilience-Realtime]
   - Wave 3 (Parallel): [Agent-Frontend-Shell-3D] + [Agent-Feature-Modals] + [Agent-Maps-PWA-Offline]
   - Wave 4 (Sequential Integration): [Agent-Venue-SaaS-Admin] + [Agent-Live-Data-Wiring]
   - Wave 5 (Parallel Hardening): [Agent-Security-Privacy-QA] + [Agent-Deploy-DevOps]
   - Wave 6 (Final Verification Gate): [Agent-Release-Auditor]
5. Enforce every Safety Gate (SG-1 through SG-6) before advancing to the next wave. If any test, build, privacy assertion, or smart-contract check fails, fix it inside that wave before proceeding.
6. Every external dependency (Gemini Vision, Polygon Amoy RPC, SMTP/Push, S3/R2) MUST support BOTH real production credentials via `.env` AND deterministic zero-crash sandbox fallback when env vars are empty.
7. Do not stop until Wave 6 passes 100% (`pytest`, Hardhat tests, `npm run build`, privacy-leak audit, responsive layout check, and production Docker build validation).
```

---

## 1. Deep Audit of Current Project (`FYNDER.md` v1.0) vs. v2.0 Target State

### 1.1 Current v1.0 Baseline Analysis
Based on the existing `FYNDER.md` specification, v1.0 establishes a strong hackathon core:
- **Frontend:** 4-tab React 18 + Vite + Tailwind PWA (`FeedAndRadar.jsx`, `ClaimEscrowFlow.jsx`, `SmartTagStudio.jsx`, `VenueSaasDesk.jsx`) with Recharts KPIs.
- **Backend:** FastAPI + SQLAlchemy (SQLite default / PostgreSQL override) with 4 routers (`items.py`, `claims.py`, `smart_tags.py`, `venue_saas.py`), 2-Tier Category-Adaptive Verification (`ai_verification_service.py`), and `escrow_service.py`.
- **Web3:** `FynderEscrow.sol` (Solidity `^0.8.20`) with voluntary bounty lock, 85%/15% split, 14-day time-locked auto-refund, and zero-PII `handoverHash`.
- **Core Privacy Invariant:** Finders upload ONLY photo(s) + found location; `found_at` and `created_at` are strictly omitted from public APIs; RAM-only Auto-PII blurring protects sensitive IDs/cards.

### 1.2 Identified Gaps & Real-World Failure Modes to Solve in v2.0
Deep real-case scenario analysis of Indian public transit (CMRL Metro, Indian Railways, airports), university campuses, and shopping malls reveals 8 critical production gaps that v2.0 resolves:

| Real-World Scenario | v1.0 Limitation | v2.0 Production Upgrade |
| :--- | :--- | :--- |
| **1. Inter-city traveler already left the city** | Owner can prove ownership via Travel OCR, but cannot physically attend handover in Chennai if they reached Bengaluru/Delhi. | **Authorized Proxy Handover Mode:** Verified owner issues a signed, time-bound **Proxy Pickup QR** to a trusted friend/family member or verified venue desk, preserving Dual-QR escrow release. |
| **2. Finder fears false theft accusation or unsafe meetup** | No official custody proof at report time and no curated safe physical handover points. | **Verified Safe-Drop Zones Map (OpenStreetMap/Leaflet)** + **Good-Samaritan Custody Receipt (PDF + SHA-256 Hash)** timestamped immediately upon finder intake. |
| **3. Underground metro / campus basement dead zones** | Live upload fails if signal drops right after snapping a found item. | **PWA Offline Intake Queue (IndexedDB + Service Worker Background Sync)** captures photos locally and auto-submits once online. |
| **4. Mass-produced identical items & scammer probing** | Claimants could repeatedly probe Tier B scoring or leak phone numbers in chat before verification. | **Claim Attempt Cooldowns + Redacted Pre-Verify Chat Guard + Explainable 5-Signal Forensic Inspector Modal** showing transparent pass/fail gates without leaking raw finder data. |
| **5. Real users deploying & inputting live data** | Seeded demo records mixed with live flows; no real auth, edit/delete lifecycle, or production storage. | **Full Production User Auth (Email/OTP + JWT + Role Switcher)**, **Real User CRUD**, **Toggleable `ENABLE_DEMO_SEED`**, and **Local/S3-R2 Media Adapter** so real users can register and use the deployed site immediately. |
| **6. Synchronous AI & RPC bottlenecks** | Direct inline calls to Gemini Vision / Polygon RPC can hang or timeout under traffic. | **Production Resilience Layer:** Async task queue, `tenacity` retries with exponential backoff, per-service **Circuit Breakers**, **WebSocket live chat & alerts**, and **APScheduler Cron** for 14-day auto-refund sweeps. |
| **7. Generic hackathon UI look** | Basic 4-tab layout with flat cards and minimal visual hierarchy. | **Flagship Obsidian-Emerald & Champagne-Gold Editorial UI** with custom typography (`Syne` + `Inter` + `JetBrains Mono`), `framer-motion` choreography, glassmorphic depth, and interactive **Free 3D WebGL Models** (Three.js / R3F). |
| **8. Venue staff & dispute handling** | Venue desk only supports 1-photo intake + basic KPIs; no dispute escalation queue. | **Full Venue Operations Console:** Bulk intake, printable physical shelf QR labels, Fraud Anomaly Watchlist, Dispute Resolution Modal, and CSV/PDF audit export. |

---

## 2. Visual Identity, Design System, Typography & Free 3D Architecture

### 2.1 Color System & Semantic Tokens (`frontend/src/styles/tokens.css` + `tailwind.config.js`)
Design FYNDER with a **High-Trust Civic Fintech & Forensic Security** aesthetic—deep obsidian-emerald surfaces paired with warm champagne gold accents (never neon-purple "AI slop", never cluttered rainbow gradients).

```css
:root {
  /* Core Surfaces (Dark Mode Default) */
  --bg-canvas: #050E0C;          /* Primary deep obsidian-emerald canvas */
  --bg-surface-1: #091916;       /* Elevated card surface */
  --bg-surface-2: #0F2621;       /* Interactive panel / modal surface */
  --bg-glass: rgba(9, 25, 22, 0.78);
  --border-subtle: rgba(110, 231, 183, 0.14);
  --border-strong: rgba(226, 180, 92, 0.36);

  /* Brand & Action Accents */
  --accent-gold: #E2B45C;        /* Primary CTA, Tier headers, Trust highlights */
  --accent-gold-hover: #F0C978;
  --accent-emerald: #10B981;     /* Verified Pass, Escrow Locked, Active Radar */
  --accent-mint: #6EE7B7;        /* Secondary telemetry & subtle highlights */

  /* Typography */
  --text-primary: #F4F7F6;       /* WCAG AAA on #050E0C */
  --text-secondary: #B8C9C4;     /* WCAG AA body copy */
  --text-muted: #7C948D;         /* Metadata, helper labels */

  /* Semantic Status */
  --status-verified: #10B981;
  --status-pending: #F59E0B;
  --status-danger: #EF4444;      /* Fraud anomaly / Temporal causality fail */
  --status-escrow: #38BDF8;      /* Smart-contract / UPI escrow state */
}

[data-theme="light"] {
  --bg-canvas: #F5F7F6;
  --bg-surface-1: #FFFFFF;
  --bg-surface-2: #EDF2F0;
  --bg-glass: rgba(255, 255, 255, 0.86);
  --border-subtle: rgba(6, 78, 59, 0.12);
  --border-strong: rgba(180, 128, 36, 0.32);
  --accent-gold: #B47D1E;
  --accent-emerald: #059669;
  --text-primary: #071A16;
  --text-secondary: #374E48;
  --text-muted: #647C75;
}
```

### 2.2 Typography Hierarchy (Google Fonts — Self-Hostable / Preconnected)
- **Display / Headlines:** `Syne` (Weights `600`, `700`, `800`) — geometric, unmistakable flagship presence for Hero, Section Titles, and Brand Wordmark.
- **UI & Body Copy:** `Inter` (Weights `400`, `500`, `600`, `700`) — crisp legibility for forms, tables, chat, and forensic scorecards.
- **Technical / Cryptographic Data:** `JetBrains Mono` (Weights `400`, `500`, `600`) — strictly used for OTP codes (`FYN-7391`), SHA-256 hashes, Polygon tx hashes, IMEI masked digits, countdown timers, and forensic point weights (`35 / 35 pts`).
- **Fluid Scale & Alignment Rules:**
  - Strict **8px spatial grid** (`p-4`, `p-6`, `gap-6`, `max-w-7xl mx-auto px-4 sm:px-6 lg:px-8`).
  - Zero orphan single-word line wraps on buttons, badges, or nav pills (`whitespace-nowrap`).
  - All numeric KPIs, timers, and rupee amounts use `tabular-nums`.
  - Minimum 14px body text on desktop and 15px on mobile forms to prevent iOS zoom.

### 2.3 Motion & Visual Effects (`framer-motion` + CSS Micro-Interactions)
- **Page Transitions:** Subtle 220ms vertical fade-lift (`y: 12 -> 0`, `opacity: 0 -> 1`) using `AnimatePresence`.
- **Forensic Scanner Sweep:** Animated emerald-gold laser scanline across uploaded item previews during live AI verification.
- **Escrow Vault Progress Ring:** Animated SVG radial ring showing the 14-day auto-refund countdown and 85%/15% payout split.
- **Reduced Motion Compliance:** Every animation and 3D canvas respects `@media (prefers-reduced-motion: reduce)` and offers a 1-click "Low-Power Mode" toggle in the navbar for older mobile phones.

### 2.4 Free 3D Models & Interactive WebGL Scenes (`three`, `@react-three/fiber`, `@react-three/drei`)
**Zero paid assets, zero fragile external hotlinks.** Build a dedicated `frontend/src/components/three/` module with WebGL context-loss protection and automatic lightweight 2D SVG fallback if WebGL is unavailable:

1. **`HeroVaultShield3D.jsx` (Landing & Command Center Hero):**
   - Procedural metallic obsidian-and-gold **3D Faceted Security Shield** enclosed by two counter-rotating emerald radar rings and 6 floating glowing asset-node particles.
   - Responds smoothly to mouse/touch parallax; subtle emissive pulse when a live match or verification event occurs.
2. **`ForensicScanner3D.jsx` (2-Tier Verification Modal Header):**
   - Interactive 3D wireframe + glassmorphic prism representing an item undergoing 5-signal forensic inspection (switches color smoothly: Amber scanning -> Emerald verified / Crimson causality fail).
3. **`SmartTagPreview3D.jsx` (Smart QR Tag Studio):**
   - Real-time **3D Orbitable Asset Tag** (toggleable between **Keychain Tag**, **Luggage Strap Tag**, and **Laptop/Phone Matte Sticker**) that maps the user's live generated QR canvas texture onto the 3D mesh surface so users can rotate and inspect their actual tag before downloading print-ready PNG/SVG/PDF!
4. **Optional Free CC0 `.glb` Loader (`ModelAssetLoader.jsx`):**
   - Supports dropping any free CC0 `.glb` model (e.g., from Poly Pizza or Khronos glTF Sample Assets) into `frontend/public/models/` via `<Suspense>` + ErrorBoundary, automatically falling back to the crisp procedural Three.js geometry above so builds never break.

---

## 3. Full Interface & Page Map (Zero Feature Removal + Complete Modal Upgrades)

Restructure the v1.0 4-tab layout into a cohesive **Production Multi-View Web App & Installable Mobile PWA** with persistent top navigation (desktop) and bottom dock navigation (mobile):

| Route / View | Purpose | Upgraded Modals & Interactive Components |
| :--- | :--- | :--- |
| **`/` — Landing & Live Trust Hub** | Immediate value proposition for public visitors + live platform stats + quick-action launchpad. | `HeroVaultShield3D`, Live Recovery Ticker (from real DB counts), 2-Tier Proof Explainer, Safe-Drop Network preview, 1-click "I Lost Something" / "I Found Something" triggers. |
| **`/feed` — Lost & Found Radar** | Unified filterable feed of Lost Alerts & Found Uploads (strictly auto-blurred, hidden finder timestamps). | **Upgraded `PostLostModal`** (multi-step wizard: Item Info -> Category-Adaptive Proofs -> Voluntary Escrow Lock -> Review), **Upgraded `PostFoundModal`** (15-sec camera/file intake: Exterior + optional Private Interior photo + Location Picker; zero text description allowed; triggers Good-Samaritan Custody Receipt), **Item Detail Drawer**, Category/City/Status filters, Offline Queue indicator. |
| **`/verify` — 2-Tier Verification & Escrow Center** | Manage active matches, run Tier A / Tier B verification, chat safely, and settle handover. | **Upgraded `VerificationModal`** (`ForensicScanner3D` + Tier A Instant Proof Tabs [Lockscreen OTP / SHA-256 IMEI+CEIR / DigiLocker Masked ID / Smart QR] + Tier B 5-Signal Explainable Scorecard with animated point bars), **Real-Time Masked Chat Drawer (WebSocket)** with PII-leak redaction guard, **Dual-QR & Proxy Handover Modal**, **14-Day Auto-Refund Countdown & Trigger Modal**. |
| **`/safe-drop` — Safe-Drop Handover Map** | Interactive map of verified public handover hubs (Metro desks, Police Help Desks, Campus Security, Mall Concierges). | **Free OpenStreetMap / Leaflet Map** (`leaflet` + `react-leaflet`), venue verification badges, operating hours, 1-click "Select as Meetup Point" into Masked Chat, and downloadable **Custody Receipt PDF**. |
| **`/tags` — FYNDER Smart QR Studio** | Create, manage, and print cryptographic recovery stickers for phones, laptops, keys, and bags. | **`SmartTagPreview3D`** (orbitable 3D tag preview), custom color/size selector, Print-Ready Sheet Export (PNG/SVG/PDF), Live Anonymous Scan Simulator (`/scan/:tagId`), and Owner Tag Registry (pause/revoke/reissue). |
| **`/venue` — B2B / Transit Venue SaaS Desk** | Role-gated multi-tenant portal (`venue_staff`, `admin`) for Metros, Railways, Colleges, Malls. | 15-sec 1-Photo Express Intake, **Bulk Intake Queue**, Printable Physical Shelf Tag Generator, **Recharts Executive Analytics** (Recovery Rate, Avg Time-to-Return, Escrow Volume, Fraud Alerts), **Anti-Theft Anomaly Watchlist**, **Dispute Resolution Modal**, and CSV Export. |
| **`/account` — User Profile, Auth & Activity** | Real-user onboarding and data ownership for public deployment. | Email/Password + OTP Login/Register Modal, Wallet Connect (Polygon Amoy / MetaMask optional) + UPI Escrow Preferences, "My Lost Alerts" (Edit/Close/Refund), "My Found Reports" (Custody Receipts), "My Smart Tags", and Theme/Low-Power toggles. |

---

## 4. Production System Design & Resilience Architecture

### 4.1 High-Level Runtime Architecture
```text
[React 18 + Vite + Three.js PWA] <== HTTPS REST + WSS ==> [FastAPI Gateway + SlowAPI Rate Limiter]
        |                                                           |
   (Offline Mode)                                     +-------------+-------------+-------------+
 [IndexedDB Queue]                                    |             |             |             |
                                             [Auth & RBAC]   [Async Worker]  [WS Hub]   [APScheduler Cron]
                                             (JWT + Roles)  (AI / EXIF / PII) (Chat/Push) (14d Refund Sweep)
                                                                    |
                                               +--------------------+--------------------+
                                               |                                         |
                                    [Circuit Breaker: AI]                    [Circuit Breaker: Web3]
                                    (Tenacity Retry + Timeout)               (Tenacity Retry + Timeout)
                                    Live Gemini Vision / Local CLIP          Live Polygon Amoy / UPI Escrow
                                    --> Deterministic Sandbox Fallback       --> Deterministic Ledger Fallback
                                               |                                         |
                                               +--------------------+--------------------+
                                                                    |
                                         [SQLAlchemy 2.0 + Alembic -> SQLite / PostgreSQL]
                                         [Media Storage Adapter -> Local Disk / S3 / R2]
```

### 4.2 Resilience & Real-Time Engineering Specifications (`backend/app/core/`)
1. **WebSockets (`backend/app/routers/ws.py`):**
   - Authenticated endpoint `WS /api/v1/ws/claims/{claim_id}?token=<jwt>` for real-time Masked Chat, typing indicators, Dual-QR handover status updates, and instant match notifications (`WS /api/v1/ws/notifications`).
   - Frontend WebSocket client implements **heartbeat ping/pong (25s)** and **automatic reconnect with exponential backoff + jitter** (`1s -> 2s -> 4s -> 8s -> max 30s`).
   - **Pre-Verification PII Redaction Guard:** Server-side regex filter strips phone numbers, emails, UPI IDs, and URLs from chat messages until verification status is `VERIFIED`.
2. **Background Cron Jobs (`backend/app/core/scheduler.py` via `APScheduler`):**
   - **Every 15 minutes:** `sweep_expired_escrows()` scans locked bounties where `expires_at <= utcnow()` and automatically triggers 100% owner refund (`auto_expired = True`) + notifies owner.
   - **Every 1 hour:** `expire_stale_lockscreen_otps()` invalidates unconfirmed OTP challenges older than 30 minutes and clears expired Proxy QR tokens.
   - **Daily:** `recompute_venue_kpis()` updates cached venue analytics snapshots.
3. **Async Task Queue (`backend/app/core/task_queue.py`):**
   - Non-blocking `asyncio.Queue` worker pool (with optional `REDIS_URL` upgrade hook) processes heavy image pipelines (RAM-only OpenCV PII blur, EXIF extraction, Gemini Vision OCR, CLIP+DINOv2 embedding comparison) so API uploads return in `< 400ms` with job status polling/WebSocket push.
4. **Timeouts, Retries with Exponential Backoff & Circuit Breakers (`backend/app/core/resilience.py`):**
   - Wrap all external calls (`Gemini Vision API`, `Polygon Amoy RPC`, `CEIR/DigiLocker mock-or-live adapters`) with:
     - Hard request timeout (`8.0s` for Vision AI, `10.0s` for Web3 RPC).
     - `tenacity` retry: 3 attempts, exponential backoff (`1s, 2s, 4s`) on transient `5xx` / network timeouts.
     - **Circuit Breaker:** Opens after 5 consecutive failures for a `60s` cooldown; while open, automatically routes to the **Deterministic Local Fallback Engine** and records `execution_mode = "fallback"` in telemetry so users never see a 500 crash.
5. **Media Storage & Zero-Leakage Pipeline (`backend/app/services/media_service.py`):**
   - Strict validation: magic-byte check (`image/jpeg`, `image/png`, `image/webp`), max `8 MB` per file.
   - **RAM-Only Processing:** Uploaded finder photos are loaded into memory (`BytesIO`), EXIF `DateTimeOriginal` is extracted into private DB column `internal_exif_at`, OpenCV detects/blurs faces, card/ID regions, and text blocks, EXIF metadata is stripped from the public output, and ONLY the blurred public derivative is served on `/uploads/public/`. Raw unblurred exterior/interior images remain strictly in `/uploads/private/` (never exposed via static routes) and are accessible solely to the server-side AI Verifier.

---

## 5. Complete Database Schema & Real-User Deployment Data Model

Migrate from simple v1.0 tables to full **SQLAlchemy 2.0 + Alembic** migrations (`backend/alembic/`):

1. **`users`**: `id`, `email` (unique), `password_hash`, `full_name`, `role` (`citizen | venue_staff | admin`), `wallet_address` (nullable), `upi_id_masked` (nullable), `venue_id` (FK, nullable), `is_verified`, `created_at`.
2. **`venues`**: `id`, `name`, `venue_type` (`metro | railway | airport | college | mall | police_desk`), `city`, `address`, `lat`, `lng`, `operating_hours`, `is_safe_drop`, `created_at`.
3. **`lost_posts`**: `id`, `owner_id` (FK), `title`, `category` (`phone | laptop | wallet_id | bag | keys | watch | documents | other`), `description`, `lost_location`, `city`, `lost_at`, `reward_inr`, `escrow_mode` (`web3 | upi_escrow | none`), `serial_hash_sha256`, `declared_contents`, `travel_proof_path`, `prior_photo_path`, `receipt_path`, `status` (`open | matched | recovered | expired | closed`), `created_at`.
4. **`found_posts`**: `id`, `finder_id` (FK), `venue_id` (FK, nullable), `category_hint`, `found_location`, `city`, `public_blurred_photo_url`, `private_exterior_path`, `private_interior_path`, `internal_found_at` (**NEVER serialized to public schemas**), `internal_exif_at` (**NEVER serialized**), `custody_receipt_hash`, `anti_theft_risk_score`, `status` (`available | claimed | handed_over | flagged`), `created_at` (**NEVER serialized on public GET**).
5. **`claim_verifications`**: `id`, `lost_post_id` (FK), `found_post_id` (FK), `claimant_id` (FK), `tier_used` (`tier_a | tier_b`), `tier_a_method`, `lockscreen_otp_code`, `lockscreen_otp_expires_at`, `temporal_gate_passed` (bool), `interior_score` (0–35), `visual_twin_score` (0–25), `travel_ocr_score` (0–20), `receipt_ocr_score` (0–20), `total_score` (0–100), `explainable_breakdown_json`, `status` (`pending | verified | rejected | disputed | completed`), `dual_qr_token`, `proxy_qr_token`, `proxy_delegate_name`, `proxy_expires_at`, `attempt_count`, `created_at`.
6. **`escrow_txs`**: `id`, `lost_post_id` (FK), `claim_id` (FK, nullable), `mode` (`web3 | upi_escrow`), `amount_inr`, `finder_payout_inr`, `platform_fee_inr`, `tx_hash`, `handover_hash`, `status` (`locked | released | refunded_manual | refunded_auto_14d`), `expires_at`, `settled_at`.
7. **`chat_messages`**: `id`, `claim_id` (FK), `sender_id` (FK), `masked_alias`, `body`, `redacted_pii` (bool), `created_at`.
8. **`smart_tags`**: `id`, `tag_code` (unique, e.g., `FYN-TAG-8841`), `owner_id` (FK), `item_label`, `category`, `style_preset` (`keychain | luggage | sticker`), `is_active`, `scan_count`, `last_scanned_at`, `created_at`.
9. **`disputes`**: `id`, `claim_id` (FK), `opened_by_id` (FK), `reason`, `status` (`open | under_review | resolved_owner | resolved_finder`), `moderator_notes`, `resolved_by_id`, `created_at`, `resolved_at`.
10. **`audit_logs`**: `id`, `actor_id`, `action`, `resource_type`, `resource_id`, `metadata_json`, `created_at`.

### Real-Data & Public Deployment Mode
- **`ENABLE_DEMO_SEED` env flag:**
  - `true` (default in local dev): seeds realistic Chennai/Bengaluru/Hyderabad Safe-Drop venues (CMRL Central Metro, Chennai Egmore, IIT Madras, Express Avenue Mall, Kempegowda Airport) + sample Lost/Found records + demo accounts (`citizen@fynder.in`, `staff@cmrl.fynder.in`, `admin@fynder.in`) so judges and testers can test immediately.
  - `false` (recommended for live public launch): boots cleanly with only verified Safe-Drop venue directory and real user registration/input—zero fake posts polluting live user data.

---

## 6. Smart Contract Hardening (`contracts/contracts/FynderEscrow.sol`)

Preserve 100% of v1.0 contract functions (`lockBounty`, `releaseBounty`, `refundBounty`, `claimExpiredRefund`, `PLATFORM_FEE_BPS = 1500`, `AUTO_REFUND_WINDOW = 14 days`) and harden for production security:
- Add **ReentrancyGuard** (`nonReentrant` modifier) and replace `.transfer()` with safe `.call{value: ...}("")` checks to avoid EVM gas-stipend failures on smart wallets.
- Add **`releaseBountyViaProxy(bytes32 itemId, address payable finder, bytes32 handoverHash, bytes32 proxyAuthHash)`** so authorized inter-city proxy pickups record both `handoverHash` and `proxyAuthHash` on-chain with zero PII.
- Add **Pausable** emergency circuit breaker (`onlyAdmin`) that pauses new locks without ever blocking `claimExpiredRefund` (so users can ALWAYS recover funds after 14 days).
- Add full **Hardhat Mocha/Chai test suite** (`contracts/test/FynderEscrow.test.js`) verifying: lock, 85/15 exact wei math, non-owner release rejection, reentrancy protection, proxy release, manual refund, and 14-day time-travel (`evm_increaseTime`) auto-refund.

---

## 7. Swarm Action Execution Plan (Waves 1–6 with Mandatory Safety Gates)

Antigravity Agent Manager executes each wave below using parallel specialist agents, verifying each **Safety Gate (SG)** before advancing.

### Wave 1 — Architecture Audit, Design System & Smart Contract Hardening (Parallel)
- **`[Agent-Arch-Audit]`**
  - Inspect all existing files in `fynder/`, verify git status, create branch `feat/fynder-v2-upgrade`, and map every existing v1.0 endpoint/component so nothing is dropped.
  - Create `backend/alembic/` configuration and upgraded `models.py` + `schemas.py` with strict Pydantic v2 public vs. internal response separation (`FoundPostPublicResponse` MUST physically exclude `internal_found_at`, `internal_exif_at`, `created_at`, `private_exterior_path`, `private_interior_path`).
- **`[Agent-Design-System]`**
  - Configure Google Fonts (`Syne`, `Inter`, `JetBrains Mono`) in `frontend/index.html`.
  - Author `frontend/src/styles/tokens.css`, update `tailwind.config.js`, add dark/light theme provider + Low-Power mode context, and build reusable primitive UI components (`GlassCard`, `GoldButton`, `StatusPill`, `ScoreBar`, `ModalShell`, `ToastStack`, `SkeletonLoader`).
- **`[Agent-Contracts-Hardening]`**
  - Upgrade `contracts/contracts/FynderEscrow.sol` with `nonReentrant`, `.call` payouts, `releaseBountyViaProxy`, and emergency pause (preserving `claimExpiredRefund` unconditionally).
  - Write and execute `contracts/test/FynderEscrow.test.js` via `npx hardhat test`.

> **SAFETY GATE SG-1 (Must Pass Before Wave 2):**
> - `npx hardhat compile` and `npx hardhat test` pass 100%.
> - Pydantic schema unit test confirms `FoundPostPublicResponse.model_fields` contains ZERO timestamp or private-path keys.

---

### Wave 2 — Backend Core, AI Forensics Upgrade & Resilience Layer (Parallel)
- **`[Agent-Backend-Core]`**
  - Implement JWT Auth & RBAC (`routers/auth.py`: `/register`, `/login`, `/me`, `/demo-switch` gated by `ENABLE_DEMO_SEED`).
  - Upgrade `routers/items.py`: full Lost Alert CRUD (create, edit, close, list mine), Found Upload (strictly photo + location only, generates SHA-256 Good-Samaritan Custody Receipt + PDF endpoint `GET /api/v1/items/found/{id}/receipt.pdf`).
  - Implement `routers/venues.py` (public Safe-Drop directory with lat/lng + filters) and `routers/disputes.py` (open dispute, moderator resolution).
  - Upgrade `routers/smart_tags.py`: create, list mine, toggle active/revoked, anonymous scan-to-alert (`GET /api/v1/tags/scan/{tag_code}`).
- **`[Agent-AI-Forensics]`**
  - Upgrade `services/media_service.py`: magic-byte validation, RAM-only OpenCV face/ID/card PII blur, EXIF extraction + public EXIF stripping, Local/S3-R2 storage adapter.
  - Upgrade `services/ai_verification_service.py`:
    - All 4 Tier A deterministic proofs (Live Lockscreen OTP with 30-min expiry, SHA-256 IMEI/Serial + CEIR check, DigiLocker Masked-ID OCR, Smart QR Tag).
    - All 5 Tier B forensic signals with structured explainable breakdown JSON (`temporal_gate`, `interior_35`, `visual_twin_25`, `travel_ocr_20`, `receipt_ocr_20`, `threshold = 75`).
    - Claim attempt rate-limiting (max 3 failed claims per user per item with cooldown) + AI Anti-Theft repeat-finder anomaly scoring.
- **`[Agent-Resilience-Realtime]`**
  - Implement `core/resilience.py` (`tenacity` retries + timeouts + Circuit Breakers for Gemini Vision & Polygon RPC with deterministic sandbox fallback).
  - Implement `core/task_queue.py` (async background processing), `core/scheduler.py` (`APScheduler` 14-day auto-refund sweep + OTP/proxy expiry), `routers/ws.py` (WebSocket Masked Chat with pre-verify PII redaction + live match alerts), and `slowapi` rate limiting + `/healthz` & `/readyz` endpoints.

> **SAFETY GATE SG-2 (Must Pass Before Wave 3):**
> - Backend starts cleanly via `uvicorn app.main:app` with zero errors in both `ENABLE_DEMO_SEED=true` and `ENABLE_DEMO_SEED=false`.
> - `pytest` passes all API tests: Auth, Lost CRUD, Found photo-only intake, **Zero-Leakage assertion (`found_at`/`created_at` absent on public GET)**, Tier A Lockscreen OTP & IMEI, Tier B Temporal Causality rejection (`found_at < lost_at` -> 100% reject), Tier B $\ge 75$ pass, WebSocket PII redaction, Dual-QR & Proxy Handover 85/15 split, and 14-day auto-refund sweep.

---

### Wave 3 — Flagship Frontend Shell, Free 3D Scenes, Upgraded Modals & Offline PWA (Parallel)
- **`[Agent-Frontend-Shell-3D]`**
  - Install `framer-motion`, `lucide-react`, `three`, `@react-three/fiber`, `@react-three/drei`, `leaflet`, `react-leaflet`, `qrcode.react`.
  - Build responsive app shell (`Navbar`, `MobileBottomDock`, `ThemeToggle`, `LowPowerToggle`, `AuthModal`, `NotificationBell` bound to WebSocket).
  - Build `/` Landing & Live Trust Hub with `HeroVaultShield3D.jsx` (procedural Three.js obsidian-gold shield + radar rings + WebGL fallback), live database metrics ticker, and quick-action CTAs.
  - Build `ForensicScanner3D.jsx` and `SmartTagPreview3D.jsx` (orbitable 3D keychain/luggage/sticker preview with live QR texture mapping).
- **`[Agent-Feature-Modals]`**
  - Upgrade **Lost & Found Radar (`/feed`)**:
    - `PostLostModal`: 4-step guided wizard with category-adaptive proof fields, voluntary ₹ reward slider, 14-day auto-refund guarantee badge, and live form validation.
    - `PostFoundModal`: 15-second 1-photo (+ optional private interior photo) intake with camera capture, Safe-Drop venue selector, visual confirmation that zero text/timestamps are published, and instant downloadable Custody Receipt.
    - Public Found Cards: crisp blurred preview badge ("Auto-PII Protected • Timestamp Hidden"), category pill, city/zone tag, and 1-click "Verify Ownership".
  - Upgrade **2-Tier Verification & Escrow Flow (`/verify`)**:
    - `VerificationModal`: `ForensicScanner3D` header, Tier A instant tabs + Tier B 5-Signal Explainable Scorecard with animated progress bars (`Pass/Fail`, `35`, `25`, `20`, `20` pts).
    - `MaskedChatDrawer`: real-time WebSocket chat with connection badge, PII-guard notice, and Safe-Drop meetup selector.
    - `HandoverModal`: Dual-QR code generator/scanner + **Proxy Pickup QR delegation tab** + live 85%/15% payout receipt + on-chain `handoverHash` copy button + 14-day refund countdown ring.
  - Upgrade **Smart QR Studio (`/tags`)**: `SmartTagPreview3D`, print-ready PNG/SVG/PDF sheet generator, tag management list, and live anonymous scan simulator.
- **`[Agent-Maps-PWA-Offline]`**
  - Build `/safe-drop` interactive Leaflet/OpenStreetMap Safe-Drop Zone Explorer (zero paid API keys) with venue filters, distance/hours, and 1-click meetup pin sharing.
  - Implement PWA Service Worker (`public/sw.js`) + `frontend/src/services/offlineQueue.js` (IndexedDB) so found-item photo uploads made offline automatically queue and sync on reconnect with a visible sync banner.

> **SAFETY GATE SG-3 (Must Pass Before Wave 4):**
> - `npm run build` succeeds with zero TypeScript/Vite/ESLint errors and clean chunk splitting (Three.js lazy-loaded via `React.lazy` so initial bundle stays fast).
> - Verify 3D scenes gracefully fall back to SVG when `lowPowerMode=true` or WebGL is mocked off.

---

### Wave 4 — Venue SaaS Console Upgrade & Full Real-Data Wiring (Sequential)
- **`[Agent-Venue-SaaS-Admin]`**
  - Upgrade `/venue` (`VenueSaasDesk.jsx`): role-protected (`venue_staff` / `admin`) operations dashboard with 15-sec Express Intake, Bulk Intake queue, Printable Shelf Tag QR generator, Recharts Recovery/Bounty/Fraud KPIs, Anti-Theft Anomaly Watchlist, Dispute Resolution Modal, and CSV export.
  - Build `/account` (`AccountPortal.jsx`): real user profile, My Lost Alerts (edit/close/refund), My Found Reports (download Custody Receipts), My Smart Tags, and Wallet/UPI Escrow settings.
- **`[Agent-Live-Data-Wiring]`**
  - Remove all hardcoded mock arrays from frontend components; wire 100% of views, KPIs, Safe-Drop map pins, Smart Tags, Chat, and Verification flows to live FastAPI endpoints + WebSockets.
  - Verify full end-to-end real user data flow: new user registers -> posts real Lost Alert with photo & ₹500 escrow -> second user uploads real Found photo -> runs Tier A / Tier B verification -> chats over WebSocket -> completes Dual-QR or Proxy Handover -> sees 85%/15% ledger update in real time.

> **SAFETY GATE SG-4 (Must Pass Before Wave 5):**
> - Zero hardcoded mock data remains in UI components.
> - End-to-end API + UI flow passes with `ENABLE_DEMO_SEED=false` using newly registered real user accounts.

---

### Wave 5 — Security, Privacy Audit & Production Deployment Packaging (Parallel)
- **`[Agent-Security-Privacy-QA]`**
  - Run automated security & privacy regression suite (`backend/tests/test_security_privacy.py`):
    - Verify `GET /api/v1/items/found` and `GET /api/v1/items/found/{id}` NEVER leak `found_at`, `internal_found_at`, `internal_exif_at`, `created_at`, or private file paths.
    - Verify `/uploads/private/` returns `403`/`404` over HTTP.
    - Verify invalid file types (`.exe`, `.svg`, `.html`, >8MB) are rejected by magic-byte validator.
    - Verify rate limiting triggers `429` on brute-force claim/login attempts.
    - Verify CORS strictly honors `ALLOWED_ORIGINS` env var.
- **`[Agent-Deploy-DevOps]`**
  - Create production multi-stage `backend/Dockerfile` and `frontend/Dockerfile` (Nginx with SPA fallback, Gzip/Brotli, security headers `CSP`, `X-Frame-Options`, `X-Content-Type-Options`).
  - Create `docker-compose.prod.yml` (Frontend + Backend + PostgreSQL 16 + healthchecks + named volumes).
  - Create `.env.example` (complete documented production & sandbox variables), `vercel.json` / `render.yaml` one-click cloud deploy manifests, and `.github/workflows/ci.yml` (runs `pytest`, Hardhat tests, and `npm run build` on every push).
  - Update `README.md` with 1-command local run, production deployment guide (Vercel + Render/Neon/Supabase), and architecture diagram.

> **SAFETY GATE SG-5 (Must Pass Before Wave 6):**
> - `pytest` (including `test_security_privacy.py`) passes 100%.
> - `docker compose -f docker-compose.prod.yml config` validates cleanly with zero syntax errors.

---

### Wave 6 — Final Autonomous Release Audit (Sequential)
- **`[Agent-Release-Auditor]`**
  - Execute full verification checklist:
    1. `cd contracts && npx hardhat test`
    2. `cd backend && pytest -v`
    3. `cd frontend && npm run build`
    4. Launch both servers locally and verify `/healthz`, `/readyz`, OpenAPI `/docs`, and frontend `/` + `/feed` + `/verify` + `/safe-drop` + `/tags` + `/venue` + `/account` return HTTP 200 with zero console errors.
    5. Verify responsive layouts at `375px` (mobile), `768px` (tablet), and `1440px` (desktop).
  - Output a concise **FYNDER v2.0 Release Summary** listing modified files, test results, live/sandbox status, and exact commands to start or deploy.

---

## 8. Complete Production `.env.example` Reference

```env
# === Core Mode ===
APP_ENV=development                          # development | production
ENABLE_DEMO_SEED=true                        # Set to false for clean public user launch
SECRET_KEY=change-me-to-a-64-char-random-hex # Required in production
ALLOWED_ORIGINS=http://localhost:5173,http://localhost:3000

# === Database ===
DATABASE_URL=sqlite:///./fynder.db           # Override with postgresql+psycopg://... in prod

# === Media Storage ===
STORAGE_BACKEND=local                        # local | s3
S3_BUCKET_NAME=
S3_ENDPOINT_URL=
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=

# === AI / Vision Forensics (Empty = Deterministic Sandbox Fallback) ===
GEMINI_API_KEY=
AI_REQUEST_TIMEOUT_SEC=8
AI_CIRCUIT_BREAKER_THRESHOLD=5

# === Web3 & Escrow (Empty = UPI-Escrow Deterministic Fallback) ===
POLYGON_AMOY_RPC_URL=
FYNDER_ESCROW_CONTRACT_ADDRESS=
DEPLOYER_PRIVATE_KEY=
PLATFORM_WALLET_ADDRESS=

# === Frontend ===
VITE_API_BASE_URL=http://localhost:8000/api/v1
VITE_WS_BASE_URL=ws://localhost:8000/api/v1
```

---

## 9. Non-Negotiable Acceptance Checklist (Zero-Compromise Verification)

- [ ] **Brand Consistency:** 100% of UI copy, manifests, smart contracts, DB names, and docs use **FYNDER** (zero leftover `FLR` strings).
- [ ] **Zero Feature Loss:** Every v1.0 feature (Tier A 4 proofs, Tier B 5-signal $\ge 75$, Zero-Leakage intake, Auto-PII Blur, Masked Chat, Dual-QR 85/15 split, 14-day Auto-Refund, Smart QR Tags, Venue SaaS Desk) works and is visually upgraded.
- [ ] **New Real-World Features Active:** Proxy Pickup QR, Safe-Drop OpenStreetMap Explorer, Good-Samaritan Custody Receipt PDF, Offline PWA Queue, Real-Time WebSocket Chat with PII Redaction, Dispute Queue, and Real User Auth/CRUD.
- [ ] **Premium Visuals & Free 3D:** Obsidian-emerald & champagne-gold tokens, `Syne` + `Inter` + `JetBrains Mono` typography, `framer-motion` polish, and 3 interactive procedural Three.js/R3F 3D components with graceful fallback.
- [ ] **Production Resilience:** WebSockets with backoff, APScheduler 14-day refund cron, async worker queue, `tenacity` retries + timeouts, Circuit Breakers, rate limiting, and Docker/Cloud deploy configs.
- [ ] **Automated Tests Green:** `npx hardhat test`, `pytest -v` (including Zero-Leakage privacy tests), and `npm run build` all pass 100%.

---

## 10. Detailed Modal & UI Interaction Blueprints (Zero Ambiguity for Swarm Agents)

Every modal in FYNDER v2.0 uses a shared `ModalShell` (`max-w-2xl` or `max-w-4xl`, backdrop blur `backdrop-blur-md`, keyboard `Esc` close, focus trap, mobile bottom-sheet transition below `640px`, and `framer-motion` spring entrance).

### 10.1 `PostLostModal.jsx` (4-Step Owner Lost Alert Wizard)
- **Step 1 — Item Identity:** Title, Category selector cards (`Phone`, `Laptop`, `Wallet / ID`, `Bag / Backpack`, `Keys`, `Watch`, `Documents`, `Other`), City & Lost Location autocomplete (pre-populated with Safe-Drop hubs + free text), Exact `lost_at` date/time picker (defaults to current local time, cannot be in the future).
- **Step 2 — Category-Adaptive Ownership Proofs (Dynamic Fields):**
  - *If `Phone` or `Laptop`:* IMEI / Serial Number input (hashed client-side preview + server-side `SHA-256`), toggle for "Enable Live Lockscreen OTP Challenge (Apple Lost Mode / Google Find Hub)", optional Purchase Invoice upload.
  - *If `Wallet / ID` or `Documents`:* Masked Last-4 Digits input + Full Name on ID (matched privately against DigiLocker/OCR in RAM; never displayed publicly).
  - *If `Bag / Keys / Watch / Other`:* Private Declared Interior Contents textarea (e.g., *"Casio fx-991EX calculator + green umbrella + red keychain"*), optional Prior Gallery Photo upload (for CLIP+DINOv2 Visual Twin), optional Proof of Travel upload (bus/train/flight ticket, metro/cab/UPI receipt), optional Purchase Receipt upload.
- **Step 3 — Voluntary Reward & Escrow Protection:**
  - Toggle: **No Reward (₹0)** or **Lock Voluntary Reward** (quick pills: `₹250`, `₹500`, `₹1,000`, `₹2,500`, or custom ₹ amount).
  - Mode selector: **Web3 Smart Contract (Polygon Amoy)** or **UPI-Escrow Ledger**.
  - Live transparent breakdown card: `85% Finder Payout`, `15% FYNDER Platform Fee`, `100% Automatic Refund after 14 Days if unclaimed`.
- **Step 4 — Review & Publish:** Summarizes proof strength meter (e.g., *"High Verification Confidence — Tier A + 2 Forensic Proofs"*), submits `multipart/form-data` to `POST /api/v1/items/lost`, and displays confirmation with shareable alert link.

### 10.2 `PostFoundModal.jsx` (15-Second Zero-Leakage Finder Intake)
- **Strict Privacy Enforcement in UI:** Physically omit any "Description" or "Security Question" text inputs so finders can NEVER accidentally leak identifying details. Show a clear inline badge: *"Privacy Shield Active: Your upload timestamp is hidden and sensitive IDs/faces are auto-blurred in RAM."*
- **Inputs:**
  1. **Exterior Photo (Required):** Direct mobile camera capture (`capture="environment"`) or drag-and-drop image upload with instant client-side size/type validation (`<= 8 MB`, JPG/PNG/WebP).
  2. **Private Interior Photo (Optional, Recommended for Bags/Wallets):** Explicitly labeled *"AI-Only Private Photo — Never Shown Publicly"* so Tier B Interior Contents Vision Match can verify genuine owners.
  3. **Category Hint + Found Location / Safe-Drop Venue:** Select nearest Safe-Drop desk or enter station/campus zone.
- **Offline Support:** If `navigator.onLine === false`, saves the payload + image blobs into IndexedDB (`offlineQueue.js`) and shows a persistent amber sync banner: *"Saved offline — will auto-upload when signal returns."*
- **Instant Post-Submit Reward:** Displays the generated **Good-Samaritan Custody Receipt** (`SHA-256` hash + timestamp proof) with a 1-click **Download Custody Receipt PDF** button protecting the finder from false theft allegations.

### 10.3 `VerificationModal.jsx` (2-Tier Explainable Proof Engine)
- **Header:** Renders `ForensicScanner3D.jsx` (switches from scanning amber to verified emerald or rejected crimson).
- **Tab A — Tier A (100% Deterministic Instant Proofs):**
  - *Live Lockscreen OTP:* Generates `FYN-XXXX` with 30-minute countdown timer; owner pushes via Apple Lost Mode / Google Find Hub; finder confirms code -> instant `100% VERIFIED`.
  - *SHA-256 Serial/IMEI + CEIR Check:* Verifies cryptographic hash equality + displays CEIR stolen-device clearance badge.
  - *DigiLocker Masked-ID Match:* Matches name + last-4 digits extracted in RAM against owner's masked ID.
  - *FYNDER Smart QR Tag:* Instant cryptographic tag match.
- **Tab B — Tier B (5-Signal Forensic AI Scorecard, Threshold $\ge 75/100$):**
  - **Hard Gate Banner:** `Hidden Temporal Causality Gate (found time >= lost time)` — if `FAIL`, displays clear rejection reason without revealing the finder's hidden timestamp.
  - **4 Animated Score Bars (Total 100 pts):**
    - Interior / Hidden-Contents Vision Match (`0–35 pts`)
    - CLIP + DINOv2 Micro-Defect Visual Twin (`0–25 pts`)
    - Proof of Travel / Presence OCR (`0–20 pts`)
    - Purchase Receipt / Warranty OCR (`0–20 pts`)
  - **Explainable Reasoning List:** Concise human-readable bullet points explaining what matched (e.g., *"Matched 3 of 3 declared interior items; ticket route correlates with Chennai Central corridor"*).
  - **Anti-Probing Cooldown:** Displays remaining claim attempts (`3 max`) before temporary cooldown lock.

### 10.4 `HandoverModal.jsx` (Dual-QR + Authorized Proxy Pickup + Escrow Settlement)
- **Standard Direct Meetup Tab:**
  - Displays Owner Confirmation QR + Finder Scan Input (or camera scanner) + Live Unlock / Key-Fit physical check reminder.
  - Shows 14-day Auto-Refund SVG radial countdown ring + live `85% Finder / 15% FYNDER` payout preview.
- **Authorized Proxy Pickup Tab (Inter-City Travelers):**
  - Allows a verified owner who already left the city to nominate a trusted friend/family member or Safe-Drop desk staff by name + last-4 ID digits.
  - Generates a signed, 24-hour expiring **Proxy Pickup QR (`proxy_qr_token`)** that executes `FynderEscrow.releaseBountyViaProxy(...)` on scan while recording both `handoverHash` and `proxyAuthHash` on-chain.
- **Post-Settlement Proof Card:** Displays immutable `handoverHash`, Polygon Amoy tx link (or UPI-Escrow receipt ID), and downloadable settlement summary.

---

## 11. Complete v2.0 REST & WebSocket API Contract Reference

| Method & Endpoint | Auth / Role | Rate Limit | Core Behavior & Privacy Invariants |
| :--- | :--- | :--- | :--- |
| `POST /api/v1/auth/register` | Public | `10/min` | Registers real user (`citizen` default), hashes password (`bcrypt`/`argon2`), returns JWT. |
| `POST /api/v1/auth/login` | Public | `15/min` | Authenticates user, returns access + refresh JWT. |
| `GET /api/v1/auth/me` | Authenticated | `60/min` | Returns user profile, role, wallet/UPI settings, and activity counts. |
| `POST /api/v1/auth/demo-switch` | Public (Seed Mode) | `20/min` | Active ONLY when `ENABLE_DEMO_SEED=true`; switches between demo Citizen / Venue Staff / Admin. |
| `POST /api/v1/items/lost` | Authenticated | `20/hr` | Creates Lost Alert + optional proof files + locks voluntary escrow (`expires_at = now + 14d`). |
| `GET /api/v1/items/lost` | Public | `120/min` | Lists open Lost Alerts with filters (`city`, `category`, `status`, `q`). |
| `PATCH /api/v1/items/lost/{id}` | Owner / Admin | `30/hr` | Edits Lost Alert details or closes alert (auto-triggers manual refund if escrow locked). |
| `POST /api/v1/items/found` | Authenticated | `30/hr` | Accepts ONLY photo(s) + location + category hint; runs RAM-only PII blur + EXIF extraction + generates `custody_receipt_hash`. |
| `GET /api/v1/items/found` | Public | `120/min` | **ZERO-LEAKAGE:** Returns blurred photo URL + location/category ONLY; strictly omits `found_at`, `internal_found_at`, `internal_exif_at`, `created_at`, and private paths. |
| `GET /api/v1/items/found/{id}/receipt.pdf` | Finder / Staff | `30/hr` | Generates downloadable Good-Samaritan Custody Receipt PDF with SHA-256 hash. |
| `POST /api/v1/claims/verify-match` | Authenticated | `10/hr` | Runs Tier A (IMEI/CEIR/DigiLocker/QR) or Tier B 5-signal forensic scoring; enforces max-3 attempt cooldown. |
| `POST /api/v1/claims/verify-lockscreen` | Authenticated | `15/hr` | Issues or validates live Lockscreen OTP challenge (`FYN-XXXX`, 30-min TTL). |
| `POST /api/v1/claims/{id}/proxy-qr` | Verified Owner | `10/hr` | Generates 24-hour signed Proxy Pickup QR for inter-city delegate handover. |
| `POST /api/v1/claims/{id}/handover` | Verified Party | `10/hr` | Validates Dual-QR or Proxy QR -> calls `FynderEscrow` -> releases 85% Finder / 15% FYNDER + zero-PII `handoverHash`. |
| `POST /api/v1/claims/{item_id}/auto-refund` | Owner / Cron | `10/hr` | Executes 100% owner refund after 14-day expiry (`simulate_expiry` allowed only in non-prod). |
| `WS /api/v1/ws/claims/{claim_id}` | Claim Parties | Heartbeat 25s | Real-time Masked Chat with pre-verification PII redaction filter & live handover events. |
| `WS /api/v1/ws/notifications` | Authenticated | Heartbeat 25s | Pushes instant match alerts, verification results, and escrow settlement events. |
| `POST /api/v1/tags/create` | Authenticated | `20/hr` | Creates pre-registered FYNDER Smart QR Asset Tag with chosen 3D style preset. |
| `GET /api/v1/tags/mine` | Authenticated | `60/min` | Lists owner's Smart QR tags with scan counts and active/revoked status. |
| `PATCH /api/v1/tags/{id}` | Owner | `30/hr` | Pauses, reactivates, or revokes a Smart QR tag. |
| `GET /api/v1/tags/scan/{tag_code}` | Public | `60/min` | Anonymous scan-to-alert endpoint: notifies owner immediately without exposing owner PII. |
| `GET /api/v1/venues/safe-drop` | Public | `120/min` | Returns verified Safe-Drop hubs (`lat`, `lng`, `venue_type`, `operating_hours`) for Leaflet map. |
| `POST /api/v1/venue/intake` | `venue_staff` / `admin` | `60/hr` | Express 1-photo (or batch) intake tagged to staff's tenant `venue_id`. |
| `GET /api/v1/venue/analytics` | `venue_staff` / `admin` | `60/min` | Returns real SQL-aggregated Recharts KPIs (recovery rate, avg return hours, escrow volume, fraud flags). |
| `GET /api/v1/venue/export.csv` | `venue_staff` / `admin` | `10/hr` | Downloads tenant audit CSV (strictly stripped of citizen PII). |
| `POST /api/v1/disputes` | Claim Parties | `10/hr` | Opens a moderated dispute on a contested claim and freezes escrow release until resolved. |
| `PATCH /api/v1/disputes/{id}/resolve` | `venue_staff` / `admin` | `30/hr` | Records moderator resolution (`resolved_owner` or `resolved_finder`) with audit log entry. |
| `GET /healthz` & `GET /readyz` | Public | Unlimited | Liveness + DB/Scheduler/Circuit-Breaker readiness probes for Docker & cloud platforms. |

---

## 12. Free 3D WebGL Architecture & Performance Guardrails (`frontend/src/components/three/`)

To deliver a genuinely flagship look without slowing down mobile devices or relying on paid assets:
1. **Lazy-Loaded WebGL Boundary (`ThreeCanvasBoundary.jsx`):**
   - Wrap all 3D components in `React.lazy` + `<Suspense fallback={<StaticSvgFallback />}>` + React `ErrorBoundary`.
   - Listen to `webglcontextlost` and automatically switch to the crisp matching SVG fallback if a low-end phone drops WebGL context.
   - Cap pixel ratio to `dpr={[1, 1.5]}` and pause `useFrame` rotation when `document.hidden === true` or `lowPowerMode === true`.
2. **`HeroVaultShield3D.jsx` Specification:**
   - **Core Mesh:** Custom extruded faceted shield geometry with `meshPhysicalMaterial` (`color="#09241E"`, `metalness={0.75}`, `roughness={0.18}`, `clearcoat={1.0}`, `reflectivity={0.9}`).
   - **Trim & Emblem:** Brushed champagne-gold inner bevel (`color="#E2B45C"`, `metalness={0.9}`, `roughness={0.22}`) + glowing emerald core crystal (`emissive="#10B981"`, `emissiveIntensity={1.4}`).
   - **Orbital Rings:** Two thin `TorusGeometry` radar rings rotating along opposing oblique axes with subtle gold/emerald point lights.
   - **Interaction:** Smooth damped tilt (`THREE.MathUtils.lerp`) following pointer coordinates.
3. **`ForensicScanner3D.jsx` Specification:**
   - Translucent wireframe icosahedron/prism inside a scanning emerald laser plane that oscillates vertically along the Y-axis during active verification, snapping smoothly to solid emerald on `VERIFIED` or crimson on `REJECTED`.
4. **`SmartTagPreview3D.jsx` Specification:**
   - Renders the user's live generated QR code onto an offscreen `<canvas>`, converts it to a `THREE.CanvasTexture`, and maps it onto a rounded-bevel 3D plate (`Keychain` with metallic keyring torus, `Luggage Tag` with leather-textured strap loop, or `Matte Sticker`).
   - Uses `<OrbitControls enableZoom={false} autoRotate autoRotateSpeed={1.6} />` so users can spin and inspect their real QR tag before downloading.

---

## 13. Production Deployment & Automated Verification Matrix

### 13.1 Production Container & Cloud Blueprint
- **`backend/Dockerfile`:** Multi-stage Python 3.12-slim build installing `libgl1` + `libglib2.0-0` (for headless OpenCV), non-root `appuser`, `alembic upgrade head` entrypoint, and `uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 2`.
- **`frontend/Dockerfile`:** Multi-stage Node 20 build (`npm ci && npm run build`) -> `nginx:1.27-alpine` serving `/usr/share/nginx/html` with SPA `try_files $uri $uri/ /index.html;`, Gzip compression, `Cache-Control: immutable` on hashed assets, and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`).
- **One-Click Cloud Manifests:**
  - `vercel.json` for zero-config frontend deployment on Vercel.
  - `render.yaml` for backend web service + managed PostgreSQL database on Render.
  - `docker-compose.prod.yml` for self-hosted VPS deployment (`frontend`, `backend`, `postgres:16-alpine`, healthchecks, persistent `pgdata` and `uploads` volumes).

### 13.2 Mandatory Automated Test Suite (`backend/tests/` & `contracts/test/`)
Antigravity MUST implement and pass every test case below before closing Wave 6:

1. **`test_zero_leakage_found_public_api`:** Uploads a found item with EXIF timestamp -> calls `GET /api/v1/items/found` -> asserts `found_at`, `internal_found_at`, `internal_exif_at`, `created_at`, and `private_exterior_path` are **strictly absent** from JSON keys and that `public_blurred_photo_url` exists and has EXIF stripped.
2. **`test_private_uploads_blocked`:** Requests raw private upload path over HTTP -> asserts `403` or `404`.
3. **`test_tier_a_lockscreen_otp_and_imei`:** Issues `FYN-XXXX` OTP -> verifies confirmation unlocks `VERIFIED` state; verifies `SHA-256` IMEI match + CEIR clearance.
4. **`test_tier_b_temporal_causality_rejection`:** Submits claim where `owner.lost_at > finder.internal_found_at` -> asserts hard rejection (`temporal_gate_passed == False`) regardless of visual score.
5. **`test_tier_b_forensic_threshold_pass`:** Submits valid `lost_at <= found_at` with interior contents + visual twin + travel OCR + receipt OCR -> asserts `total_score >= 75` and Masked Chat unlock.
6. **`test_dual_qr_and_proxy_handover_85_15_split`:** Completes handover on ₹1,000 escrow -> asserts exact `₹850` Finder payout, `₹150` FYNDER fee, and non-empty zero-PII `handover_hash`.
7. **`test_14_day_auto_refund_cron`:** Simulates expired 14-day bounty -> runs `sweep_expired_escrows()` -> asserts `status == "refunded_auto_14d"` and `100%` owner refund.
8. **`test_ws_chat_pii_redaction`:** Sends phone number & UPI ID over WebSocket before verification -> asserts server redacts sensitive patterns (`[REDACTED]`).
9. **`test_file_upload_security`:** Attempts uploading disguised `.html` / `.exe` and >8MB payload -> asserts `400` / `413` rejection.
10. **`test_clean_launch_no_demo_seed`:** Boots app with `ENABLE_DEMO_SEED=false` -> asserts zero seeded fake lost/found posts while Safe-Drop venues and user registration work cleanly.
11. **`FynderEscrow.test.js` (Hardhat):** Verifies `lockBounty`, `releaseBounty` (85%/15% wei split), `releaseBountyViaProxy`, `nonReentrant`, `refundBounty`, and `claimExpiredRefund` after 14 days via EVM time travel.
