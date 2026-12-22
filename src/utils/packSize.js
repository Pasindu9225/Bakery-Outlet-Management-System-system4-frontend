import { useEffect, useState } from "react";

// What one pack/can/box holds, so "0.9 pack" also reads "450 g" (client 18 Dec 2026).
// Stock and recipes stay counted in packs; this only adds the contents next to them.

// the same container units as the server (util/PackUnits), singular or plural
const PACK_UNITS = /^(packs?|packets?|cans?|box(es)?|bottles?|sacks?)$/i;

let cache = null;
let loading = null;

const norm = (s) => String(s || "").trim().toUpperCase();

/** Builds lookups from the /pack-sizes rows: by material code, row id, then name. */
export function buildPackIndex(rows) {
  const byCode = {}, byId = {}, byName = {};
  (rows || []).forEach((r) => {
    const p = { size: Number(r.packSize), uom: r.packUom };
    if (!(p.size > 0) || !p.uom) return;
    if (r.materialCode) byCode[norm(r.materialCode)] ??= p;
    if (r.rawMaterialId != null) byId[r.rawMaterialId] = p;
    if (r.materialName) byName[norm(r.materialName)] ??= p;
  });
  return { byCode, byId, byName };
}

const trim = (n) => String(Number(n.toFixed(3)));

/** " (450 g)" for 0.9 of a 500 g pack; "" when the unit isn't a pack or its size is unknown. */
export function packContents(index, qty, unit, { code, id, name } = {}) {
  const q = Number(qty);
  if (!index || !q || !PACK_UNITS.test(String(unit || "").trim()) || !isFinite(q)) return "";
  const p = index.byCode[norm(code)] || index.byId[id] || index.byName[norm(name)];
  if (!p) return "";
  let amount = q * p.size, uom = p.uom;
  if (/^kg$/i.test(uom) && Math.abs(amount) < 1) { amount *= 1000; uom = "g"; }
  if (/^(l|ltr|litre|liter)$/i.test(uom) && Math.abs(amount) < 1) { amount *= 1000; uom = "ml"; }
  return ` (${trim(amount)} ${uom})`;
}

/** Loads the pack sizes once per page load; returns the index (null until loaded). */
export function usePackSizes() {
  const [index, setIndex] = useState(cache);
  useEffect(() => {
    if (cache) return;
    loading ??= fetch(`${process.env.REACT_APP_BASE_URL}/api/v1/storekeeper/pack-sizes`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("authToken")}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => (cache = buildPackIndex(rows)))
      .catch(() => { loading = null; return null; });
    let live = true;
    loading.then((ix) => live && ix && setIndex(ix));
    return () => { live = false; };
  }, []);
  return index;
}
