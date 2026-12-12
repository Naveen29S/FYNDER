# FYNDER — Final Single-Prompt Google Antigravity Master Build Spec

> **How to use in Google Antigravity:** Place `FYNDER.md` in your workspace root (`fynder/`) and paste the **Single-Shot Antigravity Kickoff Prompt** below into Antigravity Agent Manager.

## Single-Shot Antigravity Kickoff Prompt (Copy-Paste Directly)

```text
Build "FYNDER — Zero-Leakage AI Verification & Escrow-Protected Lost & Found Network" strictly per `FYNDER.md`.

TOKEN-EFFICIENCY & RELIABILITY RULES (CRITICAL):
- Write concise, modular production code; skip verbose docstrings, tutorial comments, and dead boilerplate.
- Never rewrite files that already pass tests; make targeted edits only.
- Default to SQLite (`sqlite:///./fynder.db`) with seamless PostgreSQL override via `DATABASE_URL`.
- Every external service (Gemini Vision API, Polygon Amoy RPC) MUST support LIVE mode (when `.env` key is set) AND DETERMINISTIC SANDBOX FALLBACK (when empty) so the entire app works out-of-the-box with zero crashes.

EXECUTION BATCHES (verify each batch before moving to the next):
Batch 1 (Infra + Smart Contract):
- Create monorepo skeleton (`fynder/`), `.env.example`, `docker-compose.yml`, `README.md`, and `/contracts/contracts/FynderEscrow.sol` (voluntary reward escrow + 85% Finder / 15% Fynder auto-split on Dual-QR handover + zero-PII `handoverHash` + 14-day time-locked auto-refund) + Hardhat deploy script (`scripts/deploy.js`).

Batch 2 (FastAPI Backend + 2-Tier Category-Adaptive Verifier + Web3):
- Build `/backend` with seeded Chennai/India demo data (`items_seed.json`), `ai_verification_service.py` implementing:
  - TIER A (100% Deterministic Instant Proofs):
    (1) Live Lockscreen OTP Challenge for phones/tablets/laptops (Apple Lost Mode / Google Find Hub code, e.g., `FYN-7391`),
    (2) SHA-256 Serial/IMEI Hash + CEIR stolen-device check,
    (3) Wallet/ID Masked-4-Digit + DigiLocker match,
    (4) Pre-Registered FYNDER Smart QR Asset Tag match.
  - TIER B (5-Signal Forensic AI for Bags/Keys/Watches/Everyday Items — NO live GPS geo-proximity, Threshold >= 75/100):
    (1) Hidden Temporal Causality Gate (`found_at >= lost_at` + EXIF `DateTimeOriginal` — Hard Pass/Fail),
    (2) Interior/Hidden-Contents Vision Match (0–35 pts: finder uploads private exterior+interior photos, owner declares contents),
    (3) CLIP + DINOv2 Micro-Defect "Visual Twin" Prior-Photo Match (0–25 pts),
    (4) Proof of Travel/Presence OCR (0–20 pts: bus/train/flight ticket, cab/metro/UPI receipt, or EXIF photo),
    (5) Purchase Receipt / Warranty OCR (0–20 pts).
  - Plus OpenCV + Pillow RAM-only Auto-PII Blurring & AI Anti-Theft Anomaly Detector, `escrow_service.py` (`web3.py` + UPI-escrow fallback with 14-day auto-refund), `smart_tags.py`, and multi-tenant `venue_saas.py` (`citizen`, `venue_staff`, `admin`).
  - CRITICAL ZERO-LEAKAGE PRIVACY RULES:
    * Finder posts accept ONLY photo(s) + found location + internal hidden `found_at` timestamp (NO description text from finder, NO finder-to-owner questions).
    * Public `GET /api/v1/items/found` responses MUST NEVER expose `found_at` or `created_at` date/time.
    * App handles verification, masked chat, and escrow/commission only; physical exchange is coordinated directly by owner and finder.

Batch 3 (React 18 + Vite + Tailwind Mobile PWA):
- Build `/frontend` with installable PWA (`public/manifest.json`) and 4 polished, high-contrast views:
  1. Lost Alert + Found Upload Feed (Owner submits item details, lost location, exact `lost_at`, optional Prior Photo, Purchase Receipt, Proof of Travel, or Lockscreen OTP/Serial, and locks voluntary ₹ reward in 14-day Escrow; Finder uploads ONLY exterior/interior photo + found location — public cards hide finder date/time and show auto-blurred preview).
  2. 2-Tier Verification & Dual-QR Escrow Handover (displays Tier A 100% Deterministic Proof OR Tier B 5-Signal Forensic Scorecard, 14-day refund countdown -> unlocks Masked Chat for direct physical meetup -> Dual-QR Handover releases 85% to Finder / 15% to Fynder + zero-PII handover hash).
  3. Smart QR Asset Tags (generate printable FYNDER QR recovery stickers + simulate anonymous scan-to-alert).
  4. B2B / Transit Venue SaaS Desk (CMRL Metro / Railway / College / Mall portal: 15-sec 1-photo intake + Recharts recovery, bounty & fraud-alert KPIs).

Batch 4 (Automated Verification):
- Run `pytest` smoke tests covering all FastAPI endpoints (including Tier A Lockscreen/IMEI proof, Tier B Temporal Causality rejection, hidden-timestamp public API assertion, Dual-QR 85/15 split, and 14-day auto-refund), run `npm run build`, and confirm both backend and frontend servers start cleanly.
```

---

## 1. Brand & Domain Tech Stack

- **Project Name:** **FYNDER**
- **Tagline:** *Zero-Leakage AI Verification & Escrow-Protected Lost & Found Network*
- **Platform Scope:** Automated ownership verification, masked chat, and Web3/UPI reward escrow (85% Finder / 15% Fynder split + **14-day time-locked auto-refund**). Physical handover is coordinated directly between verified owner and finder.

| Category | Chosen Stack | Role in FYNDER |
| :--- | :--- | :--- |
| **Web & App (Frontend PWA)** | React 18, Vite, Tailwind CSS, Mobile PWA (`manifest.json`), Recharts | Lost/Found feed, 2-Tier AI verification scorecard, camera upload, Dual-QR scanner, Venue SaaS KPI charts |
| **Backend & Multi-Tenant SaaS** | Python, FastAPI, SQLAlchemy, PostgreSQL (SQLite default), Docker | REST verification pipelines, hidden-timestamp enforcement, role-based Venue SaaS (`citizen`, `venue_staff`, `admin`) |
| **AI / ML & Forensics** | Gemini Vision, CLIP + DINOv2, OpenCV, Pillow & EXIF | RAM-only Auto-PII blurring, Interior Vision match, micro-defect Visual Twin, Travel & Receipt OCR, EXIF temporal checks |
| **Web3 & Escrow** | Solidity `^0.8.20`, Polygon Amoy, Hardhat, `web3.py` (+ UPI-escrow fallback) | Voluntary bounty lock, 14-day time-locked auto-refund, Dual-QR 85%/15% auto-split, zero-PII `handoverHash` |

---

## 2. Compact Monorepo Structure

```text
fynder/
├── backend/
│   ├── app/
│   │   ├── main.py                        # FastAPI app, CORS, static blurred uploads, auto-seed
│   │   ├── config.py                      # Env settings + LIVE/SANDBOX flags
│   │   ├── database.py                    # SQLAlchemy engine (SQLite default / Postgres override)
│   │   ├── models.py                      # User, LostPost, FoundPost, ClaimVerification, EscrowTx, SmartTag, Venue
│   │   ├── data/items_seed.json           # Seeded Chennai Metro, Railway & College demo posts
│   │   ├── routers/
│   │   │   ├── items.py                   # POST /lost (details+proofs+reward), POST /found (photo+loc only)
│   │   │   ├── claims.py                  # POST /verify-match, /verify-lockscreen, /handover, /auto-refund, /chat
│   │   │   ├── smart_tags.py              # POST /tags/create, GET /tags/scan/{tag_id}
│   │   │   └── venue_saas.py              # POST /venue/intake, GET /venue/analytics
│   │   └── services/
│   │       ├── ai_verification_service.py # Tier A (Lockscreen/IMEI/ID/QR) + Tier B (Temporal/Interior/DINOv2/Travel/Receipt)
│   │       └── escrow_service.py          # 85/15 bounty split + 14-day time-locked auto-refund + Web3/UPI ledger
│   ├── tests/test_api.py
│   └── requirements.txt
├── frontend/
│   ├── public/manifest.json
│   └── src/
│       ├── App.jsx                        # 4-tab shell (Lost/Found, AI Verify & Escrow, QR Tags, Venue SaaS)
│       ├── components/
│       │   ├── FeedAndRadar.jsx           # Owner form (details+proofs+reward) & Finder form (photo+loc only, hidden date)
│       │   ├── ClaimEscrowFlow.jsx        # 2-Tier verification card, 14-day refund timer, masked chat, Dual-QR handover
│       │   ├── SmartTagStudio.jsx         # Generate + simulate scanning a FYNDER Smart QR recovery tag
│       │   └── VenueSaasDesk.jsx          # Metro/Campus 1-photo intake + Recharts KPIs + fraud alerts
│       └── services/api.js
├── contracts/
│   ├── contracts/FynderEscrow.sol
│   └── scripts/deploy.js
├── docker-compose.yml
├── .env.example
└── README.md
```

---

## 3. Category-Adaptive 2-Tier Verification Engine

**Strict Zero-Leakage Rules:** Finders upload **only** Photo(s) + Found Location (internal `found_at` is **never** exposed publicly). Zero finder text descriptions and zero finder-to-owner questions.

### Tier A — 100% Deterministic Proofs (Instant Auto-Verify)
1. **Live Lockscreen OTP Challenge (Phones/Tablets/Laptops):** App generates a one-time code (e.g., `FYN-7391`); owner pushes it to their lockscreen via Apple Lost Mode / Google Find Hub -> Finder confirms code/photo -> **100% cryptographic ownership proof**.
2. **SHA-256 Serial / IMEI Hash + CEIR Check:** Private `SHA256(serial_or_imei)` comparison between finder's device scan and owner's invoice/submission + CEIR stolen-device check.
3. **Wallet / ID Masked-Digit + DigiLocker Match:** AI OCR privately extracts name + last-4 ID digits in RAM from the finder's blurred-to-public photo and matches owner's verified DigiLocker/Masked ID.
4. **Pre-Registered FYNDER Smart QR Tag:** Scanning a FYNDER tag links cryptographically to the owner's hashed profile.

### Tier B — 5-Signal Forensic AI (Bags, Keys, Watches, Books — Threshold $\ge 75/100$)
1. **Hidden Temporal Causality Gate (Hard Pass/Fail):** `finder.found_at >= owner.lost_at` + camera EXIF `DateTimeOriginal` check.
2. **Interior / Hidden-Contents Vision Match (0–35 pts):** Finder uploads private exterior + interior photos (never shown unblurred); AI checks owner's declared contents directly against the interior image.
3. **CLIP + DINOv2 Micro-Defect "Visual Twin" Match (0–25 pts):** Matches scratches, stickers, and stitching between an owner's older gallery photo and the finder's unblurred photo.
4. **Proof of Travel / Presence OCR (0–20 pts):** Verifies route/venue/date from bus/train/flight ticket, cab/metro/UPI receipt, or EXIF photo (works across cities after the traveler has left).
5. **Purchase Receipt / Warranty OCR (0–20 pts):** Extracts brand, model, and purchase date (`<= lost_at`).
6. **Auto-Unlock:** Any Tier A `PASS` **OR** (Tier B Temporal `PASS` + Score $\ge 75/100$) unlocks **Masked Chat** -> direct physical meetup (Live Unlock / Key-Fit check) -> **Dual-QR Handover** releases escrow.

---

## 4. Core API Contracts (`/backend`)

1. **`POST /api/v1/items/lost`** (`multipart/form-data`): Owner details, `lost_location`, `lost_at`, `reward_inr`, `escrow_mode` (`web3 | upi_escrow`), `serial_or_imei`, `declared_contents`, plus optional `travel_proof_file`, `prior_photo_file`, `receipt_file`. Locks reward with `expires_at = now + 14 days`.
2. **`POST /api/v1/items/found`** (`multipart/form-data`): `exterior_photo`, optional `interior_photo`, `found_location`, `finder_id`, `venue_id`. Runs Anti-Theft check, EXIF extraction, and RAM-only Auto-PII Blur. **Public `GET /api/v1/items/found` strictly omits `found_at` and `created_at`.**
3. **`POST /api/v1/claims/verify-match`** & **`POST /api/v1/claims/verify-lockscreen`**: Runs Tier A deterministic proof or Tier B 5-signal forensic scorecard -> unlocks masked chat + Dual-QR handover token.
4. **`POST /api/v1/claims/{claim_id}/handover`**: Dual-QR scan -> calls `FynderEscrow.releaseBounty()` -> **85% Finder / 15% Fynder** auto-split + zero-PII on-chain handover hash.
5. **`POST /api/v1/claims/{item_id}/auto-refund`**: Triggers 100% owner refund once 14-day window expires (`simulate_expiry` toggle for live demo).

---

## 5. Smart Contract (`contracts/contracts/FynderEscrow.sol`)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract FynderEscrow {
    address public platformWallet;
    uint256 public constant PLATFORM_FEE_BPS = 1500; // 15% Fynder, 85% Finder
    uint256 public constant AUTO_REFUND_WINDOW = 14 days;

    struct Bounty {
        address owner;
        address finder;
        uint256 amount;
        uint256 expiresAt;
        bytes32 handoverHash;
        bool released;
        bool refunded;
    }

    mapping(bytes32 => Bounty) public bounties;

    event BountyLocked(bytes32 indexed itemId, address indexed owner, uint256 amount, uint256 expiresAt);
    event BountyReleased(bytes32 indexed itemId, address indexed finder, uint256 finderPayout, uint256 platformFee, bytes32 handoverHash);
    event BountyRefunded(bytes32 indexed itemId, address indexed owner, uint256 amount, bool autoExpired);

    constructor(address _platformWallet) {
        platformWallet = _platformWallet;
    }

    function lockBounty(bytes32 itemId) external payable {
        require(msg.value > 0, "Bounty must be > 0");
        require(bounties[itemId].owner == address(0), "Already locked");
        uint256 expiresAt = block.timestamp + AUTO_REFUND_WINDOW;
        bounties[itemId] = Bounty(msg.sender, address(0), msg.value, expiresAt, bytes32(0), false, false);
        emit BountyLocked(itemId, msg.sender, msg.value, expiresAt);
    }

    function releaseBounty(bytes32 itemId, address payable finder, bytes32 handoverHash) external {
        Bounty storage b = bounties[itemId];
        require(msg.sender == b.owner, "Only owner can confirm handover");
        require(!b.released && !b.refunded, "Already settled");
        b.finder = finder;
        b.handoverHash = handoverHash;
        b.released = true;

        uint256 fee = (b.amount * PLATFORM_FEE_BPS) / 10000;
        uint256 payout = b.amount - fee;
        payable(platformWallet).transfer(fee);
        finder.transfer(payout);
        emit BountyReleased(itemId, finder, payout, fee, handoverHash);
    }

    function refundBounty(bytes32 itemId) external {
        Bounty storage b = bounties[itemId];
        require(msg.sender == b.owner && !b.released && !b.refunded, "Cannot refund");
        b.refunded = true;
        payable(b.owner).transfer(b.amount);
        emit BountyRefunded(itemId, b.owner, b.amount, false);
    }

    function claimExpiredRefund(bytes32 itemId) external {
        Bounty storage b = bounties[itemId];
        require(b.owner != address(0) && !b.released && !b.refunded, "Already settled");
        require(block.timestamp >= b.expiresAt, "14-day window not expired");
        b.refunded = true;
        payable(b.owner).transfer(b.amount);
        emit BountyRefunded(itemId, b.owner, b.amount, true);
    }
}
```

---

## 6. Environment Configuration (`.env.example`)

```env
DATABASE_URL=sqlite:///./fynder.db
GEMINI_API_KEY=
POLYGON_AMOY_RPC_URL=
FYNDER_ESCROW_CONTRACT_ADDRESS=
DEPLOYER_PRIVATE_KEY=
PLATFORM_WALLET_ADDRESS=
VITE_API_BASE_URL=http://localhost:8000/api/v1
```
