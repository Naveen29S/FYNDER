import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BatteryCharging,
  Check,
  CheckCircle2,
  KeyRound,
  LogIn,
  LogOut,
  Moon,
  Pencil,
  QrCode,
  ShieldCheck,
  Sun,
  UserCheck,
  UserPlus,
  Wallet,
  WifiOff,
  X,
  XCircle
} from "lucide-react";
import {
  PERSONA_PRESETS,
  loginUser,
  registerUser,
  setManualAuth,
  switchPersona,
  updateLostAlert
} from "../services/api";
import {
  hasFirebaseConfig,
  onFirebaseAuthChange,
  signInWithGoogle,
  signOutFirebase
} from "../services/firebase";
import {
  connectPolygonWallet,
  getWalletState,
  hasBrowserWallet
} from "../services/web3Wallet";
import { getOfflineCount } from "../services/offlineQueue";
import {
  GlassCard,
  GoldButton,
  StatusPill,
  useTheme,
  useToast
} from "./ui/index.js";

const DEV_MODE_KEY = "fynder_dev_mode";

function readInitialDevMode() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DEV_MODE_KEY) === "true";
  } catch {
    return false;
  }
}

export default function AccountPortal({
  auth,
  lostPosts = [],
  smartTags = [],
  onOpenLostModal,
  onOpenTagModal,
  onOpenInspector,
  onRefresh
}) {
  const { theme, toggleTheme, lowPowerMode, toggleLowPowerMode } = useTheme();
  const toast = useToast();

  const [devMode, setDevMode] = useState(() => readInitialDevMode());
  const toggleDevMode = () => {
    setDevMode((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(DEV_MODE_KEY, String(next));
        } catch {
          // Ignore storage errors
        }
      }
      return next;
    });
  };

  const [mode, setMode] = useState("login");
  const [submitting, setSubmitting] = useState(false);
  const [offlineCount, setOfflineCount] = useState(0);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [displayAlias, setDisplayAlias] = useState("");
  const [contact, setContact] = useState("");
  const [formError, setFormError] = useState("");

  // Inline Lost Alert Edit / Close state
  const [editingAlertId, setEditingAlertId] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [busyAlertId, setBusyAlertId] = useState("");
  const [alertOverrides, setAlertOverrides] = useState({});

  // Firebase Auth + Polygon Web3 Wallet state
  const firebaseConfigured = hasFirebaseConfig();
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [firebaseBusy, setFirebaseBusy] = useState(false);
  const [walletState, setWalletState] = useState({
    mode: "sandbox_fallback",
    hasWallet: false,
    hasContract: false,
    address: null,
    chainId: null,
    isPolygonAmoy: false
  });
  const [walletBusy, setWalletBusy] = useState(false);

  useEffect(() => {
    const unsubFb = onFirebaseAuthChange((fbUser) => {
      setFirebaseUser(fbUser);
    });
    getWalletState()
      .then((state) => {
        if (state) setWalletState(state);
      })
      .catch(() => {});
    return () => {
      unsubFb();
    };
  }, []);

  useEffect(() => {
    let active = true;
    getOfflineCount()
      .then((count) => {
        if (active) setOfflineCount(count);
      })
      .catch(() => {
        if (active) setOfflineCount(0);
      });
    return () => {
      active = false;
    };
  }, []);

  const user = auth?.user || null;
  const hasLiveToken = Boolean(
    auth?.accessToken ||
      (typeof window !== "undefined" && window.localStorage.getItem("fynder_token"))
  );

  const myLostAlerts = useMemo(
    () =>
      lostPosts
        .filter((p) => !user?.id || p.owner_id === user.id || p.user_id === user.id)
        .map((p) => (alertOverrides[p.id] ? { ...p, ...alertOverrides[p.id] } : p))
        .slice(0, 6),
    [lostPosts, user, alertOverrides]
  );

  const mySmartTags = smartTags.slice(0, 5);

  const persistSession = (resp) => {
    const token = resp?.access_token || "";
    if (token && typeof window !== "undefined") {
      try {
        window.localStorage.setItem("fynder_token", token);
      } catch {
        // Ignore storage errors
      }
    }
    setManualAuth({
      accessToken: token,
      user: resp?.user || auth?.user,
      presetKey: "account_live"
    });
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setFormError("");
    if (!identifier.trim() || !password) {
      setFormError("Please enter your alias, email, or contact and password.");
      return;
    }
    setSubmitting(true);
    try {
      const resp = await loginUser({
        identifier: identifier.trim(),
        password
      });
      persistSession(resp);
      setPassword("");
      toast.success("Signed in", `Welcome back, ${resp?.user?.display_alias || "FYNDER member"}.`);
    } catch (err) {
      const msg = err?.detail || "Login failed. Check your credentials and try again.";
      setFormError(msg);
      toast.error("Sign-in failed", msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setFormError("");
    if (!displayAlias.trim() || !contact.trim() || !password) {
      setFormError("Display alias, contact/email, and password are required.");
      return;
    }
    setSubmitting(true);
    try {
      const resp = await registerUser({
        display_alias: displayAlias.trim(),
        contact: contact.trim(),
        password,
        role: "citizen"
      });
      persistSession(resp);
      setPassword("");
      toast.success("Account created", "Your private FYNDER account is ready.");
    } catch (err) {
      const msg = err?.detail || "Registration failed. Try a different alias or contact.";
      setFormError(msg);
      toast.error("Registration failed", msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = () => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("fynder_token");
      } catch {
        // Ignore storage errors
      }
    }
    setManualAuth({
      accessToken: "",
      user: {
        id: "usr-citizen-ananya",
        role: "citizen",
        venue_id: null,
        display_alias: "Ananya R."
      },
      presetKey: "citizen_ananya"
    });
    toast.info("Signed out", "Session token cleared from this device.");
  };

  const startEditingAlert = (post) => {
    setEditingAlertId(post.id);
    setEditTitle(post.title || "");
    setEditLocation(post.lost_location || post.last_seen_location || "");
  };

  const cancelEditingAlert = () => {
    setEditingAlertId("");
    setEditTitle("");
    setEditLocation("");
  };

  const handleSaveAlertEdit = async (e, postId) => {
    e.preventDefault();
    const cleanTitle = editTitle.trim();
    const cleanLocation = editLocation.trim();
    if (cleanTitle.length < 2 || cleanLocation.length < 2) {
      toast.warning("Invalid input", "Title and location must each be at least 2 characters.");
      return;
    }

    setBusyAlertId(postId);
    try {
      const updated = await updateLostAlert(postId, {
        title: cleanTitle,
        lost_location: cleanLocation
      });
      setAlertOverrides((prev) => ({
        ...prev,
        [postId]: updated || { title: cleanTitle, lost_location: cleanLocation }
      }));
      cancelEditingAlert();
      toast.success("Lost alert updated", `Updated "${cleanTitle}" at ${cleanLocation}.`);
      if (onRefresh) {
        await onRefresh();
      }
    } catch (err) {
      toast.error("Update failed", err?.detail || err?.message || "Could not update lost alert.");
    } finally {
      setBusyAlertId("");
    }
  };

  const handleCloseAlert = async (post) => {
    setBusyAlertId(post.id);
    try {
      const updated = await updateLostAlert(post.id, { status: "closed" });
      setAlertOverrides((prev) => ({
        ...prev,
        [post.id]: updated || { status: "closed" }
      }));
      if (editingAlertId === post.id) {
        cancelEditingAlert();
      }
      toast.success(
        "Alert closed & reward refunded",
        Number(post.reward_inr) > 0
          ? `₹${Number(post.reward_inr).toLocaleString("en-IN")} protected reward marked for owner refund.`
          : "Lost alert marked closed."
      );
      if (onRefresh) {
        await onRefresh();
      }
    } catch (err) {
      toast.error("Close alert failed", err?.detail || err?.message || "Could not close lost alert.");
    } finally {
      setBusyAlertId("");
    }
  };

  const handleGoogleSignIn = async () => {
    setFirebaseBusy(true);
    try {
      const res = await signInWithGoogle();
      if (res?.ok && res.user) {
        setFirebaseUser(res.user);
        setManualAuth({
          accessToken: res.idToken || "",
          user: {
            id: `fb-${res.user.uid}`,
            role: "citizen",
            venue_id: null,
            display_alias: res.user.displayName || res.user.email || "Google Member"
          },
          presetKey: "account_firebase"
        });
        toast.success("Google Sign-In active", `Signed in as ${res.user.displayName || res.user.email}.`);
      } else {
        toast.info(
          "Firebase Auth standby",
          res?.error || "Configure VITE_FIREBASE_* keys to enable Google Sign-In."
        );
      }
    } finally {
      setFirebaseBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setFirebaseBusy(true);
    try {
      await signOutFirebase();
      setFirebaseUser(null);
      toast.info("Signed out of Google", "Firebase session cleared.");
    } finally {
      setFirebaseBusy(false);
    }
  };

  const handleConnectWallet = async () => {
    setWalletBusy(true);
    try {
      const res = await connectPolygonWallet();
      const next = await getWalletState();
      setWalletState({ ...next, ...res });
      if (res?.connected && res.address) {
        toast.success(
          "Polygon Wallet Connected",
          `${res.address.slice(0, 6)}...${res.address.slice(-4)} (${res.isPolygonAmoy ? "Polygon Amoy" : `Chain ${res.chainId}`})`
        );
      } else {
        toast.info(
          "Web3 Sandbox Mode",
          "No browser wallet detected — FYNDER escrow runs in safe server sandbox mode."
        );
      }
    } catch (err) {
      toast.error("Wallet connection failed", err?.message || "Could not connect Polygon wallet.");
    } finally {
      setWalletBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {/* Left Column: Current Profile + Display & Advanced Controls */}
      <div className="space-y-5 lg:col-span-1">
        <GlassCard variant="elevated" padding="md" className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
                Active Profile
              </p>
              <h2 className="mt-1 font-display text-lg font-bold text-[var(--text-primary)]">
                {user?.display_alias || "Ananya R."}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {user?.role === "venue_staff"
                  ? "Venue Staff"
                  : user?.role === "admin"
                    ? "Operations Admin"
                    : "Citizen Member"}
              </p>
            </div>
            <StatusPill tone={hasLiveToken ? "emerald" : "gold"} dot size="xs">
              {hasLiveToken ? "Signed In" : "Demo Session"}
            </StatusPill>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-center">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3">
              <div className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {myLostAlerts.length}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Lost Alerts
              </div>
            </div>
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3">
              <div className="flex items-center justify-center gap-1 text-lg font-bold text-[var(--accent-emerald)] tabular-nums">
                <WifiOff className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                {offlineCount}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Offline Queue
              </div>
            </div>
          </div>

          {hasLiveToken && (
            <GoldButton
              variant="outline"
              size="sm"
              className="w-full"
              onClick={handleLogout}
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
            >
              Sign Out Session
            </GoldButton>
          )}
        </GlassCard>

        {/* Google Sign-In + Protected Escrow */}
        <GlassCard variant="default" padding="md" className="space-y-4">
          <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
            Sign-In &amp; Protected Escrow
          </h3>

          {/* Google Sign-In */}
          <div className="space-y-2 border-b border-[var(--border-subtle)] pb-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)]">Google Sign-In</span>
              <StatusPill tone={firebaseUser ? "emerald" : "gold"} size="xs">
                {firebaseUser ? "Connected" : "Ready"}
              </StatusPill>
            </div>
            {firebaseUser ? (
              <div className="space-y-2">
                <p className="truncate text-[11px] text-[var(--text-secondary)]">
                  {firebaseUser.displayName || firebaseUser.email}
                </p>
                <GoldButton
                  variant="outline"
                  size="sm"
                  className="w-full"
                  loading={firebaseBusy}
                  onClick={handleGoogleSignOut}
                  leftIcon={<LogOut className="h-3.5 w-3.5" />}
                >
                  Sign Out Google
                </GoldButton>
              </div>
            ) : firebaseConfigured ? (
              <GoldButton
                variant="emerald"
                size="sm"
                className="w-full"
                loading={firebaseBusy}
                onClick={handleGoogleSignIn}
                leftIcon={<LogIn className="h-3.5 w-3.5" />}
              >
                Continue with Google
              </GoldButton>
            ) : (
              <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                Quick Google sign-in is ready for your account.
              </p>
            )}
          </div>

          {/* Protected Escrow */}
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <Wallet className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                Protected Escrow
              </span>
              <StatusPill tone={walletState.address ? "emerald" : "neutral"} size="xs">
                {walletState.address ? "Connected" : "Polygon Amoy • Ready"}
              </StatusPill>
            </div>
            {walletState.address ? (
              <div className="space-y-1">
                <p className="font-mono text-[11px] text-[var(--accent-emerald)]">
                  {walletState.address.slice(0, 6)}...{walletState.address.slice(-4)}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Wallet connected for reward settlement.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] text-[var(--text-muted)]">
                  Rewards are held safely in protected escrow until item handover.
                </p>
                <GoldButton
                  variant="outline"
                  size="sm"
                  className="w-full"
                  loading={walletBusy}
                  onClick={handleConnectWallet}
                  leftIcon={<Wallet className="h-3.5 w-3.5" />}
                >
                  {hasBrowserWallet() ? "Connect Wallet" : "Connect Wallet"}
                </GoldButton>
              </div>
            )}
          </div>
        </GlassCard>

        {/* Display & Developer Mode */}
        <GlassCard variant="default" padding="md" className="space-y-3">
          <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
            Display &amp; Preferences
          </h3>

          <button
            type="button"
            onClick={toggleTheme}
            className="flex w-full items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3.5 py-2.5 text-xs transition-colors duration-300 hover:border-[var(--accent-primary)]"
          >
            <span className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
              {theme === "dark" ? (
                <Moon className="h-4 w-4 text-[var(--accent-gold)]" />
              ) : (
                <Sun className="h-4 w-4 text-[var(--accent-gold)]" />
              )}
              Appearance Theme
            </span>
            <StatusPill tone="neutral" size="xs">
              {theme === "dark" ? "Dark" : "Light"}
            </StatusPill>
          </button>

          <button
            type="button"
            onClick={toggleLowPowerMode}
            className="flex w-full items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3.5 py-2.5 text-xs transition-colors duration-300 hover:border-[var(--accent-emerald)]"
          >
            <span className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
              <BatteryCharging className="h-4 w-4 text-[var(--accent-emerald)]" />
              3D Visuals
            </span>
            <StatusPill tone={lowPowerMode ? "gold" : "emerald"} size="xs">
              {lowPowerMode ? "2D Low-Power" : "3D Active"}
            </StatusPill>
          </button>

          <button
            type="button"
            onClick={toggleDevMode}
            className="flex w-full items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3.5 py-2.5 text-xs transition-colors duration-300 hover:border-[var(--accent-primary)]"
          >
            <span className="font-medium text-[var(--text-secondary)]">Developer Mode</span>
            <StatusPill tone={devMode ? "gold" : "neutral"} size="xs">
              {devMode ? "On" : "Off"}
            </StatusPill>
          </button>

          {devMode && (
            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
              <label className="block space-y-1.5 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <UserCheck className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  Demo Role Switcher
                </span>
                <select
                  value={auth?.presetKey || "citizen_ananya"}
                  onChange={(e) => {
                    const nextKey = e.target.value;
                    if (PERSONA_PRESETS[nextKey]) {
                      switchPersona(nextKey)
                        .then((nextAuth) => {
                          toast.info(
                            "Demo role switched",
                            `Active as ${nextAuth?.user?.display_alias || nextKey}.`
                          );
                        })
                        .catch(() => {});
                    }
                  }}
                  aria-label="Demo Role Switcher"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  {Object.values(PERSONA_PRESETS).map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                  {!PERSONA_PRESETS[auth?.presetKey] && (
                    <option value={auth?.presetKey || "account_live"}>
                      {auth?.user?.display_alias || "Live Account"}
                    </option>
                  )}
                </select>
              </label>

              {onOpenInspector && (
                <button
                  type="button"
                  onClick={onOpenInspector}
                  className="flex w-full items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-300 hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
                >
                  <span className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-[var(--accent-emerald)]" />
                    Open System Diagnostics
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Inspect</span>
                </button>
              )}
            </div>
          )}
        </GlassCard>
      </div>

      {/* Right Column: Login/Register + Quick Asset Lists */}
      <div className="space-y-5 lg:col-span-2">
        <GlassCard variant="elevated" padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                Account Sign-In &amp; Registration
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Sign in or create a private account to manage your lost alerts and tags.
              </p>
            </div>
            <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setFormError("");
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-300 ${
                  mode === "login"
                    ? "bg-[var(--accent-primary)] text-[var(--text-inverse)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <LogIn className="h-3.5 w-3.5" />
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setFormError("");
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-300 ${
                  mode === "register"
                    ? "bg-[var(--accent-primary)] text-[var(--text-inverse)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Register
              </button>
            </div>
          </div>

          {formError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
              {formError}
            </div>
          )}

          {mode === "login" ? (
            <form onSubmit={handleLogin} className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">Alias, Email, or Contact</span>
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ananya@fynder.app"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
              <div className="flex justify-end sm:col-span-2">
                <GoldButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={submitting}
                  leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                >
                  Sign In to FYNDER
                </GoldButton>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">Display Alias</span>
                <input
                  type="text"
                  value={displayAlias}
                  onChange={(e) => setDisplayAlias(e.target.value)}
                  placeholder="Vikram S."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">Email / Contact</span>
                <input
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="vikram@example.com"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
              <div className="flex justify-end sm:col-span-3">
                <GoldButton
                  type="submit"
                  variant="emerald"
                  size="sm"
                  loading={submitting}
                  leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                >
                  Create Private Account
                </GoldButton>
              </div>
            </form>
          )}
        </GlassCard>

        {/* Retrieved & Returned History */}
        {myLostAlerts.some((p) => p.status === "recovered" || p.status === "handed_over") && (
          <GlassCard variant="emerald" padding="md" className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 font-display text-sm font-bold text-[var(--text-primary)]">
                <CheckCircle2 className="h-4 w-4 text-[var(--accent-emerald)]" />
                Retrieved &amp; Returned History
              </h4>
              <StatusPill tone="emerald" size="xs">
                {myLostAlerts.filter((p) => p.status === "recovered" || p.status === "handed_over").length} Returned
              </StatusPill>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {myLostAlerts
                .filter((p) => p.status === "recovered" || p.status === "handed_over")
                .map((post) => (
                  <div
                    key={`hist-${post.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-emerald)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[var(--text-primary)]">
                        {post.title || post.category}
                      </div>
                      <div className="truncate text-[11px] text-[var(--text-muted)]">
                        {post.lost_location || "Verified Meetup"}
                      </div>
                    </div>
                    <StatusPill tone="emerald" size="xs">
                      Retrieved
                    </StatusPill>
                  </div>
                ))}
            </div>
          </GlassCard>
        )}

        {/* Quick Lists: My Lost Alerts & Smart Tags */}
        <div className="grid gap-4 md:grid-cols-2">
          <GlassCard variant="default" padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 font-display text-sm font-bold text-[var(--text-primary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--accent-emerald)]" />
                My Lost Alerts
              </h4>
              {onOpenLostModal && (
                <button
                  type="button"
                  onClick={onOpenLostModal}
                  className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  + New Alert
                </button>
              )}
            </div>
            {myLostAlerts.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No active lost alerts yet.</p>
            ) : (
              <div className="space-y-2.5">
                {myLostAlerts.map((post) => {
                  const isEditing = editingAlertId === post.id;
                  const isBusy = busyAlertId === post.id;
                  const isClosedOrDone =
                    post.status === "closed" ||
                    post.status === "recovered" ||
                    post.status === "refunded";
                  return (
                    <div
                      key={post.id}
                      className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[var(--text-primary)]">
                            {post.title || post.category}
                          </div>
                          <div className="truncate text-[11px] text-[var(--text-muted)]">
                            {post.lost_location || post.last_seen_location || "Location protected"}
                          </div>
                        </div>
                        <StatusPill
                          tone={
                            post.status === "open"
                              ? "gold"
                              : post.status === "closed" || post.status === "refunded"
                                ? "neutral"
                                : "emerald"
                          }
                          size="xs"
                        >
                          {post.status || "open"}
                        </StatusPill>
                      </div>

                      {isEditing ? (
                        <form
                          onSubmit={(e) => handleSaveAlertEdit(e, post.id)}
                          className="space-y-2 border-t border-[var(--border-subtle)] pt-2"
                        >
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={200}
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            aria-label="Edit lost item title"
                            placeholder="Item title"
                            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                          />
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={200}
                            value={editLocation}
                            onChange={(e) => setEditLocation(e.target.value)}
                            aria-label="Edit lost location"
                            placeholder="Lost location"
                            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={cancelEditingAlert}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-1)]"
                            >
                              <X className="h-3 w-3" />
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={isBusy}
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-emerald)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-inverse)] hover:brightness-110 disabled:opacity-50"
                            >
                              <Check className="h-3 w-3" />
                              {isBusy ? "Saving..." : "Save"}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                          <button
                            type="button"
                            disabled={isBusy || isClosedOrDone}
                            onClick={() => startEditingAlert(post)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-300 hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit Location/Title
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || isClosedOrDone}
                            onClick={() => handleCloseAlert(post)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-600 transition hover:bg-rose-500/20 disabled:opacity-40 dark:text-rose-300"
                          >
                            <XCircle className="h-3 w-3" />
                            {isBusy ? "Closing..." : "Close Alert (Refund)"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>

          <GlassCard variant="default" padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 font-display text-sm font-bold text-[var(--text-primary)]">
                <QrCode className="h-4 w-4 text-[var(--accent-gold)]" />
                My Smart Tags
              </h4>
              {onOpenTagModal && (
                <button
                  type="button"
                  onClick={() => onOpenTagModal({ mode: "create", tag: null })}
                  className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  + Create Tag
                </button>
              )}
            </div>
            {mySmartTags.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No Smart QR tags registered yet.</p>
            ) : (
              <div className="space-y-2">
                {mySmartTags.map((tag) => (
                  <div
                    key={tag.tag_id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[var(--text-primary)]">
                        {tag.item_label}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[var(--accent-emerald)]">
                        {tag.tag_id}
                      </div>
                    </div>
                    <StatusPill tone={tag.status === "lost_alert" ? "gold" : "emerald"} size="xs">
                      {tag.scan_count ?? 0} scans
                    </StatusPill>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
