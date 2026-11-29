import { useEffect, useState } from "react";

// Offline counter billing (client 30 Nov). While the internet is down the POS sells from the item list it saved last,
// keeps each counter bill on this computer with a temporary number (OFF-...), and sends it when the internet is back.
// The server saves a bill only once per reference, keeps its offline time, and never refuses it for stock.

const QUEUE = "posOfflineBills";
const DEVICE = "posDeviceId";
const SEQ = "posOfflineSeq";

const read = (key, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

/** No answer from the server at all (not an error the server sent back). */
export const isNetworkError = (err) => !!err && !err.response && (err.code === "ERR_NETWORK" || err.message === "Network Error" || !navigator.onLine);

/** Saved copy of a list the POS needs offline (items, payment methods), with when it was saved. */
export const saveCache = (key, data) => write(`posCache:${key}`, { savedAt: new Date().toISOString(), data });
export const loadCache = (key) => read(`posCache:${key}`, null);

/** After an offline bill: the saved item list shows the sold quantities gone (soldByProduct: productId -> qty). */
export const takeFromSavedItems = (key, soldByProduct) => {
  const saved = loadCache(key);
  if (!saved || !Array.isArray(saved.data)) return;
  write(`posCache:${key}`, {
    ...saved,
    data: saved.data.map((it) => (soldByProduct[it.productId]
      ? { ...it, currentQty: Math.max(0, (it.currentQty || 0) - soldByProduct[it.productId]) } : it)),
  });
};

/** Short id of this computer, so two tills never make the same offline number. */
const deviceId = () => {
  let id = read(DEVICE, null);
  if (!id) {
    id = Math.random().toString(36).slice(2, 6).toUpperCase();
    write(DEVICE, id);
  }
  return id;
};

/** A new reference for a bill: OFF-<computer>-<number>. Every POS bill carries one, so a bill sent twice is saved once. */
export const newBillRef = () => {
  const n = (read(SEQ, 0) || 0) + 1;
  write(SEQ, n);
  return `OFF-${deviceId()}-${String(n).padStart(4, "0")}`;
};

/** This computer's local time as the server reads it (yyyy-MM-ddTHH:mm:ss, no time zone). */
export const localNow = () => {
  const d = new Date();
  const p = (v) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

export const offlineBills = () => read(QUEUE, []);
const setBills = (bills) => {
  write(QUEUE, bills);
  window.dispatchEvent(new Event("pos-offline-bills"));
};

/** Keeps a counter bill on this computer until it can be sent; false when the browser cannot store it. */
export const queueBill = (saleData) => {
  const bills = offlineBills();
  bills.push({ ref: saleData.clientRef, sale: saleData, status: "WAITING", error: null });
  if (!write(QUEUE, bills)) return false;
  window.dispatchEvent(new Event("pos-offline-bills"));
  return true;
};

let syncing = false;
/**
 * Sends the waiting bills one by one (oldest first). A bill the server refuses keeps its reason (FAILED) and stays
 * here for the manager; no answer at all stops until the next try. Returns how many were sent.
 */
export async function syncBills(submit) {
  if (syncing || !navigator.onLine) return 0;
  syncing = true;
  let sent = 0;
  try {
    for (const bill of offlineBills()) {
      if (bill.status !== "WAITING") continue;
      try {
        await submit(bill.sale);
        setBills(offlineBills().filter((b) => b.ref !== bill.ref));
        sent += 1;
      } catch (err) {
        if (isNetworkError(err)) break;
        setBills(offlineBills().map((b) => (b.ref === bill.ref ? { ...b, status: "FAILED", error: err.message || "Refused" } : b)));
      }
    }
  } finally {
    syncing = false;
  }
  return sent;
}

/** A refused bill the manager has dealt with (e.g. entered again by hand): it leaves this computer. */
export const removeBill = (ref) => setBills(offlineBills().filter((b) => b.ref !== ref));

/** A refused bill can be tried again (e.g. after the manager fixed the reason). */
export const retryBill = (ref) => setBills(offlineBills().map((b) => (b.ref === ref ? { ...b, status: "WAITING", error: null } : b)));

/** Online or not, the bills still on this computer; sends them whenever the internet is back (and every 30 s). */
export function useOfflineBills(submit) {
  const [online, setOnline] = useState(navigator.onLine);
  const [bills, setLocal] = useState(offlineBills());
  useEffect(() => {
    const refresh = () => setLocal(offlineBills());
    const trySend = () => { if (submit) syncBills(submit).then(refresh); };
    const up = () => { setOnline(true); trySend(); };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    window.addEventListener("pos-offline-bills", refresh);
    window.addEventListener("storage", refresh);
    const timer = setInterval(() => { if (offlineBills().some((b) => b.status === "WAITING")) trySend(); }, 30000);
    trySend();
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      window.removeEventListener("pos-offline-bills", refresh);
      window.removeEventListener("storage", refresh);
      clearInterval(timer);
    };
  }, [submit]);
  return { online, bills, waiting: bills.filter((b) => b.status === "WAITING").length, failed: bills.filter((b) => b.status === "FAILED") };
}
