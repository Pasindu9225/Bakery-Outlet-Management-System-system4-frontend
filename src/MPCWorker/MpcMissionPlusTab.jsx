import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, RefreshCw, Search } from "lucide-react";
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

/**
 * Make mission plus (owner 17 Dec): the worker records good + wasted units and the materials actually used.
 * Good units go into the MPC store; dishes in POS are counted only from mission plus made here.
 */
export default function MpcMissionPlusTab({ onMade }) {
  const [options, setOptions] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [good, setGood] = useState("");
  const [wasted, setWasted] = useState("");
  const [reason, setReason] = useState("");
  const [used, setUsed] = useState({}); // materialKey -> text the worker typed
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

  const selected = options.find((o) => o.productId === selectedId) || null;
  const total = (Number(good) || 0) + (Number(wasted) || 0);
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;

  const lines = useMemo(() => (selected?.materials || []).map((m) => {
    const recipeQty = m.perUnit * total;
    const typed = used[m.materialKey];
    const qty = typed === undefined || typed === "" ? recipeQty : Number(typed);
    return { ...m, recipeQty, qty, typed, short: qty > m.inStore + 1e-6 };
  }), [selected, total, used]);

  const pick = (id) => {
    setSelectedId(id);
    setGood(""); setWasted(""); setReason(""); setUsed({}); setError(""); setDone("");
  };

  const save = async () => {
    setError(""); setDone("");
    if (total <= 0) return setError("Enter how many were made.");
    if (Number(wasted) > 0 && !reason) return setError("Choose a reason for the wastage.");
    if (lines.some((l) => !(l.qty >= 0))) return setError("Material quantities must be numbers.");
    setSaving(true);
    try {
      await mpcApi.makeMissionPlus({
        productId: selected.productId,
        goodQty: Number(good) || 0,
        wastedQty: Number(wasted) || 0,
        wastageReason: Number(wasted) > 0 ? reason : null,
        materials: lines.map((l) => ({ materialKey: l.materialKey, qty: l.qty })),
      });
      setDone(`${formatQty(Number(good) || 0)} ${selected.name} added to the MPC store`
        + (Number(wasted) > 0 ? `, ${formatQty(wasted)} sent to wastage.` : "."));
      setGood(""); setWasted(""); setReason(""); setUsed({});
      await load();
      onMade && onMade();
    } catch (e) {
      setError(e.message);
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
          Dishes are sold only from mission plus made here. Pick one, enter how many came out good and how many were wasted.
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
            {shown.map((o) => (
              <button key={o.productId} type="button" onClick={() => pick(o.productId)}
                className={`text-left border rounded-lg p-4 transition-colors ${o.productId === selectedId
                  ? "border-brand-fg bg-hover" : "border-line bg-subtle hover:bg-hover"}`}>
                <p className="text-[14px] font-[600] text-fg mb-1">{o.name}</p>
                <p className="text-[13px] text-fg-secondary">
                  In store: <strong className={o.inStore > 0 ? "text-success" : "text-fg-muted"}>{formatQty(o.inStore)}</strong> {o.unit || ""}
                </p>
                {o.problem
                  ? <p className="text-[12px] text-error mt-1">{o.problem}</p>
                  : <p className="text-[12px] text-fg-secondary">Materials for {o.canMake} more</p>}
              </button>
            ))}
          </div>
        )}
      </div>

      {selected && (
        <div className="bg-surface rounded-lg shadow-sm border border-line p-6 space-y-4">
          <h3 className="text-[16px] font-[600] text-fg">{selected.name}</h3>
          {selected.problem ? (
            <p className="text-[13px] text-error flex items-center gap-1.5"><AlertCircle size={15} /> {selected.problem}</p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[12px] font-[500] text-fg mb-1" htmlFor="mp-good">Good (to store)</label>
                  <input id="mp-good" type="number" min="0" step="any" value={good} onChange={(e) => setGood(e.target.value)} className={INPUT} />
                </div>
                <div>
                  <label className="block text-[12px] font-[500] text-fg mb-1" htmlFor="mp-wasted">Wasted</label>
                  <input id="mp-wasted" type="number" min="0" step="any" value={wasted} onChange={(e) => setWasted(e.target.value)} className={INPUT} />
                </div>
                <div>
                  <label className="block text-[12px] font-[500] text-fg mb-1" htmlFor="mp-reason">Wastage reason</label>
                  <select id="mp-reason" value={reason} onChange={(e) => setReason(e.target.value)} disabled={!(Number(wasted) > 0)} className={INPUT}>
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
                      <th className="py-2 pr-3 font-[500]">Recipe for {formatQty(total)}</th>
                      <th className="py-2 font-[500]">Actually used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.materialKey} className="border-b border-line">
                        <td className="py-2 pr-3 text-fg">
                          {l.name}
                          {l.materialKey.startsWith("mp:") && <span className="ml-2 text-[11px] text-plum">mission plus</span>}
                        </td>
                        <td className="py-2 pr-3 text-fg-secondary">{formatQty(l.inStore)} {l.unit || ""}</td>
                        <td className="py-2 pr-3 text-fg-secondary">{formatQty(l.recipeQty)} {l.unit || ""}</td>
                        <td className="py-2">
                          <input type="number" min="0" step="any" aria-label={`${l.name} actually used`}
                            value={l.typed === undefined ? (total > 0 ? Number(l.recipeQty.toFixed(3)) : "") : l.typed}
                            onChange={(e) => setUsed((u) => ({ ...u, [l.materialKey]: e.target.value }))}
                            className={`${INPUT} max-w-[140px] ${l.short ? "border-error" : ""}`} />
                          {l.short && <p className="text-[12px] text-error mt-1">More than the store holds</p>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {error && <p className="text-[13px] text-error flex items-center gap-1.5"><AlertCircle size={15} /> {error}</p>}
              {done && <p className="text-[13px] text-success">{done}</p>}
              <button onClick={save} disabled={saving || total <= 0 || lines.some((l) => l.short)}
                className="px-4 py-2 bg-brand text-on-brand rounded-lg text-[14px] font-[600] hover:bg-brand-hover disabled:opacity-50">
                {saving ? "Saving…" : "Save"}
              </button>
            </>
          )}
        </div>
      )}
      {!selected && done && <p className="text-[13px] text-success">{done}</p>}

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
