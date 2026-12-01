import { useEffect, useRef } from "react";
import { FEATURES } from "./features";

// A USB / Bluetooth barcode scanner acts as a keyboard: it types the number very fast and presses Enter.
// A person types much slower, so keys less than MAX_GAP_MS apart ending in Enter are a scan.
const MAX_GAP_MS = 50;
const MIN_LENGTH = 4;

/** Feed it keys with their time; returns the scanned code on the Enter that ends a scan, else null. */
export function scanReader() {
  let buffer = "";
  let last = 0;
  return (key, time) => {
    if (time - last > MAX_GAP_MS) buffer = "";
    last = time;
    if (key === "Enter") {
      const code = buffer;
      buffer = "";
      return code.length >= MIN_LENGTH ? code : null;
    }
    if (key.length === 1) buffer += key;
    return null;
  };
}

/** The product with this barcode (one per product), or undefined. */
export const findByBarcode = (products, code) => {
  const c = String(code || "").trim();
  return c && FEATURES.barcode ? products.find((p) => p.barcode && p.barcode === c) : undefined;
};

const isTyping = (el) =>
  el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

/**
 * Calls onScan(code) when a scan arrives while no box has the cursor.
 * A scan into a box (e.g. the search box) types there as usual: that box's own Enter handles it.
 * ponytail: a scan while the cursor is in another box (cash amount) types into that box; click outside first.
 */
export function useBarcodeScanner(onScan, enabled = true) {
  const handler = useRef(onScan);
  handler.current = onScan;
  useEffect(() => {
    if (!enabled || !FEATURES.barcode) return undefined;
    const read = scanReader();
    const onKey = (e) => {
      if (isTyping(e.target)) return;
      const code = read(e.key, e.timeStamp || Date.now());
      if (code) {
        e.preventDefault();
        handler.current(code);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
