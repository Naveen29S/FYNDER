import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import {
  Building2,
  Download,
  MapPin,
  Moon,
  PlusCircle,
  QrCode,
  Radar,
  ShieldCheck,
  Sparkles,
  Sun,
  User
} from "lucide-react";
import FeedAndRadar from "./components/FeedAndRadar";
import ClaimEscrowFlow from "./components/ClaimEscrowFlow";
import SmartTagStudio from "./components/SmartTagStudio";
const VenueSaasDesk = lazy(() => import("./components/VenueSaasDesk"));
const SafeDropMap = lazy(() => import("./components/SafeDropMap"));
const AccountPortal = lazy(() => import("./components/AccountPortal"));
const PricingAndOnboardingModal = lazy(() =>
  import("./components/modals/PricingAndOnboardingModal")
);
const FinderTagScanView = lazy(() => import("./components/FinderTagScanView.jsx"));
import LostAlertModal from "./components/modals/LostAlertModal";
import FoundUploadModal from "./components/modals/FoundUploadModal";
import VerificationChatModal from "./components/modals/VerificationChatModal";
import DualQrHandoverModal from "./components/modals/DualQrHandoverModal";
import SmartTagStudioModal from "./components/modals/SmartTagStudioModal";
import VenueIntakeModal from "./components/modals/VenueIntakeModal";
import SystemInspectorModal from "./components/modals/SystemInspectorModal";
import {
  GoldButton,
  SkeletonLoader,
  useTheme
} from "./components/ui/index.js";
import {
  getAuthState,
  listClaims,
  listFoundPosts,
  listLostPosts,
  listSmartTags,
  subscribeAuth
} from "./services/api";

const TABS = [
  { id: "radar", label: "Lost & Found", icon: Radar },
  { id: "claims", label: "Claims", icon: ShieldCheck },
  { id: "map", label: "Safe-Drop Map", icon: MapPin },
  { id: "tags", label: "Smart QR", icon: QrCode },
  { id: "venue", label: "Venue Desk", icon: Building2 },
  { id: "account", label: "Account", icon: User }
];

const MOBILE_TABS = [
  { id: "radar", label: "Lost & Found", icon: Radar },
  { id: "claims", label: "Claims", icon: ShieldCheck },
  { id: "map", label: "Safe-Drop", icon: MapPin },
  { id: "tags", label: "Smart QR", icon: QrCode },
  { id: "account", label: "Account", icon: User }
];

function formatProfileName(auth) {
  const raw =
    auth?.displayName ||
    auth?.user?.display_alias ||
    auth?.user?.name ||
    "Ananya R.";
  return String(raw).replace(/^(Citizen|Finder|Venue Staff|Ops Admin)\s*[—-]\s*/i, "").trim() || "Account";
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [scannedTagId, setScannedTagId] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("tag")?.trim() || "";
  });
  const [activeTab, setActiveTab] = useState("radar");
  const [auth, setAuth] = useState(() => getAuthState());

  const [lostPosts, setLostPosts] = useState([]);
  const [foundPosts, setFoundPosts] = useState([]);
  const [claims, setClaims] = useState([]);
  const [smartTags, setSmartTags] = useState([]);
  const [loadingFeed, setLoadingFeed] = useState(false);

  // PWA Install Prompt
  const [installPromptEvent, setInstallPromptEvent] = useState(null);

  // Modals State
  const [lostModalOpen, setLostModalOpen] = useState(false);
  const [foundModalOpen, setFoundModalOpen] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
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
    return () => {
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onInstalled = () => {
      setInstallPromptEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPromptEvent) return;
    try {
      await installPromptEvent.prompt();
      await installPromptEvent.userChoice;
    } finally {
      setInstallPromptEvent(null);
    }
  };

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
      // Individual errors remain visible in SystemInspector diagnostics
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

  const profileName = formatProfileName(auth);

  if (scannedTagId) {
    return (
      <Suspense fallback={<SkeletonLoader variant="card" count={2} />}>
        <FinderTagScanView
          tagId={scannedTagId}
          onExit={() => {
            if (typeof window !== "undefined") {
              const url = new URL(window.location.href);
              url.searchParams.delete("tag");
              window.history.replaceState({}, "", url.toString());
            }
            setScannedTagId("");
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Clean Single-Row Civic Trust Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-glass-strong)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2.5 px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex shrink-0 items-center gap-2">
            <img
              src="/icon.svg"
              alt="FYNDER Logo"
              className="h-8 w-8 rounded-xl border border-[var(--border-subtle)] shadow-sm sm:h-9 sm:w-9 sm:rounded-2xl"
            />
            <div>
              <h1 className="font-display text-sm font-bold tracking-tight text-[var(--text-primary)] sm:text-lg">
                FYNDER
              </h1>
              <p className="hidden text-[11px] text-[var(--text-muted)] sm:block">
                Safe, private item recovery
              </p>
            </div>
          </div>

          {/* Primary Actions + Plans + PWA Install + Theme + Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <GoldButton
              variant="primary"
              size="sm"
              onClick={() => setLostModalOpen(true)}
              leftIcon={<PlusCircle className="h-3.5 w-3.5" />}
              className="whitespace-nowrap px-2.5 text-[11px] sm:px-3 sm:text-xs"
            >
              <span className="sm:hidden">Lost</span>
              <span className="hidden sm:inline">Report Lost</span>
            </GoldButton>

            <GoldButton
              variant="emerald"
              size="sm"
              onClick={() => setFoundModalOpen(true)}
              leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
              className="whitespace-nowrap px-2.5 text-[11px] sm:px-3 sm:text-xs"
            >
              <span className="sm:hidden">Found</span>
              <span className="hidden sm:inline">I Found Item</span>
            </GoldButton>

            <button
              type="button"
              onClick={() => setPricingOpen(true)}
              className="hidden h-8 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-300 hover:border-[var(--accent-gold)] hover:text-[var(--text-primary)] sm:inline-flex"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
              <span>Plans</span>
            </button>

            {installPromptEvent && (
              <button
                type="button"
                onClick={handleInstallApp}
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-[var(--accent-emerald)]/40 bg-[var(--accent-emerald)]/10 px-2.5 text-xs font-semibold text-[var(--accent-emerald)] transition-colors duration-300 hover:bg-[var(--accent-emerald)]/20"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] text-[var(--text-secondary)] transition-colors duration-300 hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
            >
              {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("account")}
              className="hidden h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors duration-300 hover:border-[var(--accent-primary)] sm:flex"
            >
              <User className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
              <span className="max-w-[120px] truncate">{profileName}</span>
            </button>
          </div>
        </div>

        {/* Clean Single-Row Navigation Tabs (Desktop/Tablet; mobile uses bottom nav bar) */}
        <nav
          aria-label="Primary sections"
          className="mx-auto hidden max-w-7xl items-center gap-1.5 overflow-x-auto whitespace-nowrap border-t border-[var(--border-subtle)] px-4 py-2 sm:flex sm:px-6"
        >
          <div className="inline-flex items-center gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/75 p-1">
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all duration-300 ${
                    active
                      ? "bg-[var(--bg-surface-1)] text-[var(--accent-primary)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? "text-[var(--accent-emerald)]" : ""}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-3.5 py-4 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6 sm:pb-6">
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

        {activeTab === "map" && (
          <Suspense fallback={<SkeletonLoader variant="card" count={2} />}>
            <SafeDropMap />
          </Suspense>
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
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-8 text-center text-xs text-[var(--text-secondary)]">
                Loading Venue Desk analytics &amp; charts...
              </div>
            }
          >
            <VenueSaasDesk
              auth={auth}
              onOpenIntakeModal={(venueId) => setVenueIntakeState({ open: true, venueId })}
              onOpenPricing={() => setPricingOpen(true)}
            />
          </Suspense>
        )}

        {activeTab === "account" && (
          <Suspense fallback={<SkeletonLoader variant="card" count={2} />}>
            <AccountPortal
              auth={auth}
              lostPosts={lostPosts}
              smartTags={smartTags}
              onOpenLostModal={() => setLostModalOpen(true)}
              onOpenTagModal={({ mode, tag }) => setTagModalState({ open: true, mode, tag })}
              onOpenInspector={() => setInspectorOpen(true)}
              onRefresh={refreshCoreData}
            />
          </Suspense>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-glass-strong)] px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur-xl sm:hidden"
      >
        {MOBILE_TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1 text-[10px] font-semibold transition-colors ${
                active
                  ? "text-[var(--accent-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "text-[var(--accent-emerald)]" : ""}`} />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* All Interactive Modals */}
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

      {pricingOpen && (
        <Suspense fallback={null}>
          <PricingAndOnboardingModal
            open={pricingOpen}
            onClose={() => setPricingOpen(false)}
            onOnboarded={() => refreshCoreData()}
          />
        </Suspense>
      )}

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
