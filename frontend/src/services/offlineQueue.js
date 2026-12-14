const DB_NAME = "fynder_offline_db";
const STORE_NAME = "offline_reports";
const DB_VERSION = 1;

const memoryFallback = new Map();

function hasIndexedDb() {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function makeReportId() {
  return `off-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    } catch (err) {
      reject(err);
    }
  });
}

export async function enqueueOfflineReport(report) {
  const entry = {
    id: report?.id || makeReportId(),
    kind: report?.kind || "lost",
    payload: report?.payload || report || {},
    createdAt: report?.createdAt || new Date().toISOString()
  };

  if (!hasIndexedDb()) {
    memoryFallback.set(entry.id, entry);
    return entry;
  }

  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(entry);
      req.onsuccess = () => resolve(entry);
      req.onerror = () => reject(req.error || new Error("Failed to store offline report"));
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    memoryFallback.set(entry.id, entry);
    return entry;
  }
}

export async function listOfflineReports() {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.values()).sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt))
    );
  }

  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        resolve(rows);
      };
      req.onerror = () => reject(req.error || new Error("Failed to list offline reports"));
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    return Array.from(memoryFallback.values()).sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt))
    );
  }
}

export async function removeOfflineReport(id) {
  if (!id) return false;
  memoryFallback.delete(id);

  if (!hasIndexedDb()) {
    return true;
  }

  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error || new Error("Failed to delete offline report"));
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    return true;
  }
}

export async function getOfflineCount() {
  if (!hasIndexedDb()) {
    return memoryFallback.size;
  }

  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.count();
      req.onsuccess = () => resolve(Number(req.result || 0));
      req.onerror = () => reject(req.error || new Error("Failed to count offline reports"));
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    return memoryFallback.size;
  }
}
