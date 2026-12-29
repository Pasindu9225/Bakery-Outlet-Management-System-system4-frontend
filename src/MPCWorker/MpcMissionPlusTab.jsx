import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, RefreshCw, Search, X } from "lucide-react";
import { getApiBaseUrl } from "../utils/config";

const BASE_URL = getApiBaseUrl();
async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers: { "Content-Type": "application/json" } });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body && body.message) || `Request failed (${res.status})`);
  return body;
}
const mpcApi = {
  missionPlus: () => request("/api/v1/worker/mpc-store/mission-plus"),
  missionPlusHistory: () => request("/api/v1/worker/mpc-store/mission-plus/history"),
  makeMissionPlus: (body) => request("/api/v1/worker/mpc-store/mission-plus/make", { method: "POST", body: JSON.stringify(body) }),
  makeAllMissionPlus: (body) => request("/api/v1/worker/mpc-store/mission-plus/make-all", { method: "POST", body: JSON.stringify(body) }),
};
const formatQty = (v) => { const n = Number(v); return Number.isFinite(n) ? String(Number(n.toFixed(3))) : "0"; };

const INPUT = "w-full px-3 py-2 border border-line rounded-md text-[14px] bg-surface text-fg focus:border-brand-fg focus:outline-none";
const REASONS = [
  ["BURNT", "Burnt / overcooked"],
  ["QUALITY_REJECT", "Quality reject"],
  ["SPILLAGE", "Spillage"],
  ["DAMAGED", "Damaged"],
  ["EXPIRED", "Expired"],
  ["OTHER", "Other"],
];
const EMPTY = { good: "", wasted: "", reason: "", used: {} };

/**
 * Make mission plus (owner 17 Dec): the worker records good + wasted units and the materials actually used.
 * Good units go into the MPC store; dishes in POS are counted only from mission plus made here.
 * Owner 29 Dec: pick several, fill each in and save them all at once (all are saved, or none).
 */
export default function MpcMissionPlusTab({ onMade }) {
  const [options, setOptions] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState([]);     // product ids, in the order picked
  const [entries, setEntries] = useState({});   // productId -> { good, wasted, reason, used: { materialKey: typed } }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [opts, hist] = await Promise.all([mpcApi.missionPlus(), mpcApi.missionPlusHistory()]);
      setOptions(opts || []);
      setHistory(hist || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;

  const forms = useMemo(() => picked.map((id) => options.find((o) => o.productId === id)).filter(Boolean).map((o) => {
    const entry = entries[o.productId] || EMPTY;
    const total = (Number(entry.good) || 0) + (Number(entry.wasted) || 0);
    const lines = (o.materials || []).map((m) => {
      const recipeQty = m.perUnit * total;
      const typed = entry.used[m.materialKey];
      const qty = typed === undefined || typed === "" ? recipeQty : Number(typed);
      return { ...m, recipeQty, qty, typed };
    });
    return { option: o, entry, total, lines };
  }), [picked, options, entries]);

  // One store for all of them: a material shared by two mission plus must cover both, and a mission plus
  // made in this save counts for one that uses it (that one is saved after it).
  const usedByKey = {};
  const madeNow = {};
  forms.forEach((f) => {
    madeNow[`mp:${f.option.productId}`] = Number(f.entry.good) || 0;
    f.lines.forEach((l) => { usedByKey[l.materialKey] = (usedByKey[l.materialKey] || 0) + (l.qty || 0); });
  });
  const isShort = (l) => usedByKey[l.materialKey] > l.inStore + (madeNow[l.materialKey] || 0) + 1e-6;
  const anyShort = forms.some((f) => f.lines.some(isShort));

  const toggle = (id) => {
    setError(""); setDone("");
    if (picked.includes(id)) {
      setPicked((p) => p.filter((x) => x !== id));
      setEntries((e) => { const next = { ...e }; delete next[id]; return next; });
    } else {
      setPicked((p) => [...p, id]);
    }
  };
  const setField = (id, field, value) =>
    setEntries((e) => ({ ...e, [id]: { ...(e[id] || EMPTY), [field]: value } }));
  const setUsed = (id, key, value) =>
    setEntries((e) => { const cur = e[id] || EMPTY; return { ...e, [id]: { ...cur, used: { ...cur.used, [key]: value } } }; });

  const save = async () => {
    setError(""); setDone("");
    if (forms.length === 0) return setError("Pick at least one mission plus.");
    for (const f of forms) {
      const name = f.option.name;
      if (f.option.problem) return setError(`${name}: ${f.option.problem} Remove it to save the others.`);
      if (f.total <= 0) return setError(`${name}: enter how many were made.`);
      if (Number(f.entry.wasted) > 0 && !f.entry.reason) return setError(`${name}: choose a reason for the wastage.`);
      if (f.lines.some((l) => !(l.qty >= 0))) return setError(`${name}: material quantities must be numbers.`);
    }
    if (anyShort) return setError("More than the store holds - check the quantities marked in red.");
    // one that uses another picked mission plus is saved after it
    const usesPicked = (f) => f.lines.some((l) => l.materialKey !== `mp:${f.option.productId}` && madeNow[l.materialKey] !== undefined);
    const ordered = [...forms].sort((a, b) => usesPicked(a) - usesPicked(b));
    setSaving(true);
    try {
      await mpcApi.makeAllMissionPlus(ordered.map((f) => ({
        productId: f.option.productId,
        goodQty: Number(f.entry.good) || 0,
        wastedQty: Number(f.entry.wasted) || 0,
        wastageReason: Number(f.entry.wasted) > 0 ? f.entry.reason : null,
        materials: f.lines.map((l) => ({ materialKey: l.materialKey, qty: l.qty })),
      })));
      const wasted = forms.filter((f) => Number(f.entry.wasted) > 0);
      setDone(forms.map((f) => `${formatQty(Number(f.entry.good) || 0)} ${f.option.name}`).join(", ") + " added to the MPC store"
        + (wasted.length ? `; wastage: ${wasted.map((f) => `${formatQty(f.entry.wasted)} ${f.option.name}`).join(", ")}.` : "."));
      setPicked([]); setEntries({});
      await load();
      onMade && onMade();
    } catch (e) {
      setError(`Nothing was saved. ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-surface rounded-lg shadow-sm border border-line p-6">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-[18px] font-[600] text-fg">Make Mission Plus</h3>
          <button onClick={load}
            className="inline-flex items-center gap-2 px-3 py-1.5 border border-line text-fg-secondary text-[13px] rounded-lg hover:bg-subtle">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
        <p className="text-[13px] text-fg-secondary mb-4">
          Dishes are sold only from mission plus made here. Pick one or more, enter how many came out good and how many
          were wasted for each, then save them all at once.
        </p>
        {options.length > 6 && (
          <div className="relative mb-4">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-secondary" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search mission plus"
              aria-label="Search mission plus" className={`${INPUT} pl-9`} />
          </div>
        )}
        {options.length === 0 ? (
          <p className="text-[13px] text-fg-secondary">
            {loading ? "Loading…" : "No mission plus found. Dishes on this MPC's menu need a BOM that uses semi-finished items."}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            {shown.map((o) => {
              const on = picked.includes(o.productId);
              return (
                <button key={o.productId} type="button" onClick={() => toggle(o.productId)} aria-pressed={on}
                  className={`text-left border rounded-lg p-4 transition-colors ${on
                    ? "border-brand-fg bg-hover" : "border-line bg-subtle hover:bg-hover"}`}>
                  <p className="text-[14px] font-[600] text-fg mb-1 flex items-center gap-1.5">
                    {on && <Check size={15} className="text-success" aria-hidden="true" />}{o.name}
                  </p>
                  <p className="text-[13px] text-fg-secondary">
                    In store: <strong className={o.inStore > 0 ? "text-success" : "text-fg-muted"}>{formatQty(o.inStore)}</strong> {o.unit || ""}
                  </p>
                  {o.problem
                    ? <p className="text-[12px] text-error mt-1">{o.problem}</p>
                    : <p className="text-[12px] text-fg-secondary">Materials for {o.canMake} more</p>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {forms.map((f) => {
        const id = f.option.productId;
        return (
          <div key={id} className="bg-surface rounded-lg shadow-sm border border-line p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-[600] text-fg">{f.option.name}</h3>
              <button type="button" onClick={() => toggle(id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-line text-fg-secondary text-[12px] rounded-md hover:bg-subtle">
                <X size={13} aria-hidden="true" /> Remove
              </button>
            </div>
            {f.option.problem ? (
              <p className="text-[13px] text-error flex items-center gap-1.5"><AlertCircle size={15} /> {f.option.problem}</p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[12px] font-[500] text-fg mb-1" htmlFor={`mp-good-${id}`}>Good (to store)</label>
                    <input id={`mp-good-${id}`} type="number" min="0" step="any" value={f.entry.good}
                      onChange={(e) => setField(id, "good", e.target.value)} className={INPUT} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-[500] text-fg mb-1" htmlFor={`mp-wasted-${id}`}>Wasted</label>
                    <input id={`mp-wasted-${id}`} type="number" min="0" step="any" value={f.entry.wasted}
                      onChange={(e) => setField(id, "wasted", e.target.value)} className={INPUT} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-[500] text-fg mb-1" htmlFor={`mp-reason-${id}`}>Wastage reason</label>
                    <select id={`mp-reason-${id}`} value={f.entry.reason} onChange={(e) => setField(id, "reason", e.target.value)}
                      disabled={!(Number(f.entry.wasted) > 0)} className={INPUT}>
                      <option value="">-- Select --</option>
                      {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="text-left text-fg-secondary border-b border-line">
                        <th className="py-2 pr-3 font-[500]">Material</th>
                        <th className="py-2 pr-3 font-[500]">In store</th>
                        <th className="py-2 pr-3 font-[500]">Recipe for {formatQty(f.total)}</th>
                        <th className="py-2 font-[500]">Actually used</th>
                      </tr>
                    </thead>
                    <tbody>
                      {f.lines.map((l) => {
                        const short = isShort(l);
                        return (
                          <tr key={l.materialKey} className="border-b border-line">
                            <td className="py-2 pr-3 text-fg">
                              {l.name}
                              {l.materialKey.startsWith("mp:") && <span className="ml-2 text-[11px] text-plum">mission plus</span>}
                            </td>
                            <td className="py-2 pr-3 text-fg-secondary">{formatQty(l.inStore)} {l.unit || ""}</td>
                            <td className="py-2 pr-3 text-fg-secondary">{formatQty(l.recipeQty)} {l.unit || ""}</td>
                            <td className="py-2">
                              <input type="number" min="0" step="any" aria-label={`${l.name} actually used for ${f.option.name}`}
                                value={l.typed === undefined ? (f.total > 0 ? Number(l.recipeQty.toFixed(3)) : "") : l.typed}
                                onChange={(e) => setUsed(id, l.materialKey, e.target.value)}
                                className={`${INPUT} max-w-[140px] ${short ? "border-error" : ""}`} />
                              {short && (
                                <p className="text-[12px] text-error mt-1">
                                  More than the store holds{usedByKey[l.materialKey] > l.qty + 1e-6 ? " (with the others picked)" : ""}
                                </p>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        );
      })}

      {(forms.length > 0 || error || done) && (
        <div className="bg-surface rounded-lg shadow-sm border border-line p-6 space-y-3">
          {error && <p className="text-[13px] text-error flex items-center gap-1.5"><AlertCircle size={15} /> {error}</p>}
          {done && <p className="text-[13px] text-success">{done}</p>}
          {forms.length > 0 && (
            <button onClick={save} disabled={saving || anyShort || forms.every((f) => f.total <= 0)}
              className="px-4 py-2 bg-brand text-on-brand rounded-lg text-[14px] font-[600] hover:bg-brand-hover disabled:opacity-50">
              {saving ? "Saving…" : forms.length === 1 ? "Save" : `Save all (${forms.length})`}
            </button>
          )}
        </div>
      )}

      <div className="bg-surface rounded-lg shadow-sm border border-line p-6">
        <h3 className="text-[16px] font-[600] text-fg mb-3">Made recently</h3>
        {history.length === 0 ? (
          <p className="text-[13px] text-fg-secondary">Nothing made yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-fg-secondary border-b border-line">
                  <th className="py-2 pr-3 font-[500]">When</th>
                  <th className="py-2 pr-3 font-[500]">Mission plus</th>
                  <th className="py-2 pr-3 font-[500]">Good</th>
                  <th className="py-2 pr-3 font-[500]">Wasted</th>
                  <th className="py-2 pr-3 font-[500]">Materials used</th>
                  <th className="py-2 font-[500]">By</th>
                </tr>
              </thead>
              <tbody>
                {history.map((b) => (
                  <tr key={b.id} className="border-b border-line align-top">
                    <td className="py-2 pr-3 text-fg-secondary whitespace-nowrap">{new Date(b.madeAt).toLocaleString()}</td>
                    <td className="py-2 pr-3 text-fg">{b.productName}</td>
                    <td className="py-2 pr-3 text-success font-[600]">{formatQty(b.goodQty)}</td>
                    <td className="py-2 pr-3 text-fg">
                      {formatQty(b.wastedQty)}{b.wastageReason ? <span className="text-fg-secondary"> ({b.wastageReason})</span> : null}
                    </td>
                    <td className="py-2 pr-3 text-fg-secondary">{materialsText(b.materialsUsed)}</td>
                    <td className="py-2 text-fg-secondary">{b.madeBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function materialsText(json) {
  try {
    return (JSON.parse(json) || []).map((m) => `${m.name} ${formatQty(m.qty)}${m.unit ? " " + m.unit : ""}`).join(", ");
  } catch {
    return "";
  }
}
