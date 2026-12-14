import { getApp, getApps, initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from "firebase/auth";
import {
  collection,
  getFirestore,
  limit,
  onSnapshot,
  query
} from "firebase/firestore";
import { getStorage } from "firebase/storage";

const ENV = (typeof import.meta !== "undefined" && import.meta.env) || {};

function readFirebaseConfig() {
  return {
    apiKey: (ENV.VITE_FIREBASE_API_KEY || "").trim(),
    authDomain: (ENV.VITE_FIREBASE_AUTH_DOMAIN || "").trim(),
    projectId: (ENV.VITE_FIREBASE_PROJECT_ID || "").trim(),
    storageBucket: (ENV.VITE_FIREBASE_STORAGE_BUCKET || "").trim(),
    messagingSenderId: (ENV.VITE_FIREBASE_MESSAGING_SENDER_ID || "").trim(),
    appId: (ENV.VITE_FIREBASE_APP_ID || "").trim()
  };
}

export function hasFirebaseConfig() {
  const cfg = readFirebaseConfig();
  return Boolean(cfg.apiKey && cfg.projectId);
}

let cachedServices = null;

function ensureFirebaseServices() {
  if (!hasFirebaseConfig()) return null;
  if (cachedServices) return cachedServices;

  const cfg = readFirebaseConfig();
  const app = getApps().length > 0 ? getApp() : initializeApp(cfg);
  cachedServices = {
    app,
    auth: getAuth(app),
    db: getFirestore(app),
    storage: getStorage(app)
  };
  return cachedServices;
}

export function getFirebaseAuth() {
  return ensureFirebaseServices()?.auth ?? null;
}

export function getFirebaseDb() {
  return ensureFirebaseServices()?.db ?? null;
}

export function getFirebaseStorage() {
  return ensureFirebaseServices()?.storage ?? null;
}

export async function signInWithGoogle() {
  const services = ensureFirebaseServices();
  if (!services) {
    return {
      ok: false,
      mode: "sandbox_fallback",
      reason: "firebase_not_configured",
      user: null,
      idToken: null
    };
  }

  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const credential = await signInWithPopup(services.auth, provider);
    const idToken = await credential.user.getIdToken();
    return {
      ok: true,
      mode: "firebase",
      user: {
        uid: credential.user.uid,
        displayName: credential.user.displayName || "",
        email: credential.user.email || "",
        photoURL: credential.user.photoURL || ""
      },
      idToken
    };
  } catch (error) {
    return {
      ok: false,
      mode: "firebase",
      reason: error?.code || "google_signin_failed",
      error: error?.message || "Google sign-in failed",
      user: null,
      idToken: null
    };
  }
}

export async function signOutFirebase() {
  const services = ensureFirebaseServices();
  if (!services) return { ok: true, mode: "sandbox_fallback" };
  await signOut(services.auth);
  return { ok: true, mode: "firebase" };
}

export function onFirebaseAuthChange(cb) {
  const services = ensureFirebaseServices();
  if (!services || typeof cb !== "function") {
    return () => {};
  }
  return onAuthStateChanged(services.auth, (user) => {
    if (!user) {
      cb(null);
      return;
    }
    cb({
      uid: user.uid,
      displayName: user.displayName || "",
      email: user.email || "",
      photoURL: user.photoURL || ""
    });
  });
}

export function subscribeCollection(collectionName, onUpdate, limitCount = 25) {
  const services = ensureFirebaseServices();
  if (!services || !collectionName || typeof onUpdate !== "function") {
    return () => {};
  }

  const safeLimit = Math.max(1, Math.min(100, Number(limitCount) || 25));
  const q = query(collection(services.db, collectionName), limit(safeLimit));

  return onSnapshot(
    q,
    (snapshot) => {
      const docs = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data()
      }));
      onUpdate(docs);
    },
    () => {
      // Gracefully ignore listener permission/network errors when falling back to REST
    }
  );
}
