import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import {
  Activity,
  Building2,
  QrCode,
  Radar,
  ShieldCheck,
  UserCheck
} from "lucide-react";
import FeedAndRadar from "./components/FeedAndRadar";
import ClaimEscrowFlow from "./components/ClaimEscrowFlow";
import SmartTagStudio from "./components/SmartTagStudio";
const VenueSaasDesk = lazy(() => import("./components/VenueSaasDesk"));
import LostAlertModal from "./components/modals/LostAlertModal";
import FoundUploadModal from "./components/modals/FoundUploadModal";
import VerificationChatModal from "./components/modals/VerificationChatModal";
import DualQrHandoverModal from "./components/modals/DualQrHandoverModal";
import SmartTagStudioModal from "./components/modals/SmartTagStudioModal";
import VenueIntakeModal from "./components/modals/VenueIntakeModal";
import SystemInspectorModal from "./components/modals/SystemInspectorModal";
import {
  PERSONA_PRESETS,
  getAuthState,
  listClaims,
  listFoundPosts,
  listLostPosts,
  listSmartTags,
  subscribeAuth,
  subscribeTelemetry,
  switchPersona
} from "./services/api";

const TABS = [
  { id: "radar", label: "Lost & Found Radar", icon: Radar },
  { id: "claims", label: "AI Verify & Escrow", icon: ShieldCheck },
  { id: "tags", label: "Smart QR Tags", icon: QrCode },
  { id: "venue", label: "Venue SaaS Desk", icon: Building2 }
];

export default function App() {
  const [activeTab, setActiveTab] = useState("radar");
  const [auth, setAuth] = useState(() => getAuthState());
  const [telemetry, setTelemetry] = useState({ summary: { hitRatePct: 0, totalRequests: 0 } });

  const [lostPosts, setLostPosts] = useState([]);
  const [foundPosts, setFoundPosts] = useState([]);
  const [claims, setClaims] = useState([]);
  const [smartTags, setSmartTags] = useState([]);
  const [loadingFeed, setLoadingFeed] = useState(false);

  // 7 Dedicated Modals State
  const [lostModalOpen, setLostModalOpen] = useState(false);
  const [foundModalOpen, setFoundModalOpen] = useState(false);
  const [verifyModalState, setVerifyModalState] = useState({
    open: false,
    claim: null,
    lostPostId: "",
    foundPostId: ""
  });
  const [handoverModalState, setHandoverModalState] = useState({
    open: false,
    claim: null,
    lostPost: null
  });
  const [tagModalState, setTagModalState] = useState({
    open: false,
    mode: "create",
    tag: null
  });
  const [venueIntakeState, setVenueIntakeState] = useState({
    open: false,
    venueId: "venue-cmrl-central"
  });
  const [inspectorOpen, setInspectorOpen] = useState(false);

  useEffect(() => {
    const unsubAuth = subscribeAuth(setAuth);
    const unsubTel = subscribeTelemetry(setTelemetry);
    return () => {
      unsubAuth();
      unsubTel();
    };
  }, []);

  const refreshCoreData = useCallback(async () => {
    setLoadingFeed(true);
    try {
      const [lost, found, clms, tags] = await Promise.all([
        listLostPosts(),
        listFoundPosts(),
        listClaims(),
        listSmartTags()
      ]);
      setLostPosts(Array.isArray(lost) ? lost : []);
      setFoundPosts(Array.isArray(found) ? found : []);
      setClaims(Array.isArray(clms) ? clms : []);
      setSmartTags(Array.isArray(tags) ? tags : []);
    } catch {
      // Individual errors remain visible in SystemInspector telemetry
    } finally {
      setLoadingFeed(false);
    }
  }, []);

  useEffect(() => {
    refreshCoreData();
  }, [refreshCoreData]);

  const handleOpenVerify = ({ claim = null, lostPostId = "", foundPostId = "" }) => {
    setVerifyModalState({
      open: true,
      claim,
      lostPostId,
      foundPostId
    });
  };

  const handleOpenHandover = ({ claim = null, lostPost = null }) => {
    setHandoverModalState({
      open: true,
      claim,
      lostPost
    });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="FYNDER Logo" className="h-9 w-9 rounded-xl shadow-md shadow-cyan-500/15" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-white sm:text-lg">FYNDER</h1>
                <span className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                  ZERO-LEAKAGE PWA
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                2-Tier AI Forensics &bull; 14-Day Escrow &bull; 85/15 Dual-QR Handover
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Persona / RBAC Switcher */}
            <label className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs">
              <UserCheck className="h-3.5 w-3.5 text-cyan-400" />
              <select
                value={auth?.presetKey || "citizen_ananya"}
                onChange={(e) => switchPersona(e.target.value).catch(() => {})}
                aria-label="Active User Persona"
                className="bg-transparent text-xs font-medium text-slate-200 focus:outline-none"
              >
                {Object.values(PERSONA_PRESETS).map((p) => (
                  <option key={p.key} value={p.key} className="bg-slate-900 text-slate-100">
                    {p.label}
                  </option>
                ))}
              </select>
            </label>

            {/* System Health & Cache Inspector Trigger */}
            <button
              type="button"
              onClick={() => setInspectorOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              <span>System &amp; Cache</span>
              <span className="rounded bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 tabular-nums">
                {telemetry.summary?.hitRatePct ?? 0}% HIT
              </span>
            </button>
          </div>
        </div>

        {/* 4-Tab Navigation */}
        <nav
          aria-label="Primary sections"
          className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2 sm:px-6"
        >
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-100"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === "radar" && (
          <FeedAndRadar
            lostPosts={lostPosts}
            foundPosts={foundPosts}
            loading={loadingFeed}
            onRefresh={refreshCoreData}
            onOpenLostModal={() => setLostModalOpen(true)}
            onOpenFoundModal={() => setFoundModalOpen(true)}
            onStartVerify={handleOpenVerify}
          />
        )}

        {activeTab === "claims" && (
          <ClaimEscrowFlow
            claims={claims}
            lostPosts={lostPosts}
            foundPosts={foundPosts}
            onOpenVerifyModal={handleOpenVerify}
            onOpenHandoverModal={handleOpenHandover}
          />
        )}

        {activeTab === "tags" && (
          <SmartTagStudio
            tags={smartTags}
            onOpenTagModal={({ mode, tag }) => setTagModalState({ open: true, mode, tag })}
          />
        )}

        {activeTab === "venue" && (
          <Suspense
            fallback={
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center text-xs text-slate-400">
                Loading Venue SaaS analytics &amp; charts...
              </div>
            }
          >
            <VenueSaasDesk
              auth={auth}
              onOpenIntakeModal={(venueId) => setVenueIntakeState({ open: true, venueId })}
            />
          </Suspense>
        )}
      </main>

      {/* All 7 Interactive Modals */}
      <LostAlertModal
        open={lostModalOpen}
        onClose={() => setLostModalOpen(false)}
        auth={auth}
        smartTags={smartTags}
        onCreated={() => refreshCoreData()}
      />

      <FoundUploadModal
        open={foundModalOpen}
        onClose={() => setFoundModalOpen(false)}
        onCreated={() => refreshCoreData()}
      />

      <VerificationChatModal
        open={verifyModalState.open}
        onClose={() => setVerifyModalState((s) => ({ ...s, open: false }))}
        auth={auth}
        lostPosts={lostPosts}
        foundPosts={foundPosts}
        initialClaim={verifyModalState.claim}
        initialLostId={verifyModalState.lostPostId}
        initialFoundId={verifyModalState.foundPostId}
        onClaimUpdated={() => refreshCoreData()}
        onOpenHandover={(clm) => {
          setVerifyModalState((s) => ({ ...s, open: false }));
          const lp = lostPosts.find((p) => p.id === clm.lost_post_id) || null;
          handleOpenHandover({ claim: clm, lostPost: lp });
        }}
      />

      <DualQrHandoverModal
        open={handoverModalState.open}
        onClose={() => setHandoverModalState((s) => ({ ...s, open: false }))}
        claim={handoverModalState.claim}
        lostPost={handoverModalState.lostPost}
        onSettled={() => refreshCoreData()}
      />

      <SmartTagStudioModal
        open={tagModalState.open}
        onClose={() => setTagModalState((s) => ({ ...s, open: false }))}
        auth={auth}
        initialMode={tagModalState.mode}
        selectedTag={tagModalState.tag}
        tags={smartTags}
        onTagCreated={() => refreshCoreData()}
        onTagScanned={() => refreshCoreData()}
      />

      <VenueIntakeModal
        open={venueIntakeState.open}
        onClose={() => setVenueIntakeState((s) => ({ ...s, open: false }))}
        auth={auth}
        initialVenueId={venueIntakeState.venueId}
        onIntakeComplete={() => refreshCoreData()}
      />

      <SystemInspectorModal
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        auth={auth}
        lostPosts={lostPosts}
        foundPosts={foundPosts}
        onDataMutated={() => refreshCoreData()}
      />
    </div>
  );
}
