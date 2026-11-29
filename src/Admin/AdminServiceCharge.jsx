import React, { useEffect, useState } from "react";
import { HandCoins } from "lucide-react";
import toast from "react-hot-toast";
import AdminNavBar from "../component/AdminNavBar.jsx";
import AdminSidebar from "../component/AdminSidebar.jsx";
import Loader from "../component/Loader.jsx";
import axiosInstance from "../services/api";
import { friendlyError } from "../utils/friendlyError";

/** Admin > Service Charge (client 29 Nov): one % for the whole system; the cashier adds it, or not, on a table bill. */
export default function AdminServiceCharge() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [saved, setSaved] = useState(null);
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axiosInstance.get("/api/v1/admin/service-charge");
      setSaved(Number(res.data.percent));
      setValue(String(Number(res.data.percent)));
    } catch (e) {
      setError(friendlyError(e, { fallback: "Could not load the service charge." }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const n = Number(value);
  const invalid = value.trim() === "" || Number.isNaN(n) || n < 0 || n > 100;

  const save = async (e) => {
    e.preventDefault();
    if (invalid) return;
    setSaving(true);
    try {
      const res = await axiosInstance.put("/api/v1/admin/service-charge", { percent: n });
      setSaved(Number(res.data.percent));
      setValue(String(Number(res.data.percent)));
      toast.success(Number(res.data.percent) > 0 ? `Service charge is now ${Number(res.data.percent)}%.` : "Service charge is off (0%).");
    } catch (err) {
      toast.error(friendlyError(err, { fallback: "Could not save the service charge." }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex bg-app h-screen overflow-hidden relative font-sans">
      <AdminSidebar sidebarOpen={sidebarOpen} />
      <div className="flex-1 flex flex-col h-screen overflow-hidden">
        <AdminNavBar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} activeSection="Service Charge" />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          <div className="mb-6">
            <h1 className="text-[22px] font-[700] text-fg-strong mb-1">Service Charge</h1>
            <p className="text-[14px] text-fg-secondary">
              The % added to a table bill when the cashier ticks "Add service charge". It is charged on the bill after discounts.
            </p>
          </div>

          {loading ? (
            <Loader variant="section" text="Loading..." />
          ) : error ? (
            <div className="bg-surface border border-line rounded-lg p-6 text-center">
              <p className="text-[14px] text-error mb-3">{error}</p>
              <button onClick={load} className="px-4 py-2 bg-brand text-on-brand rounded-lg text-[13px] font-[600] hover:bg-brand-hover">
                Retry
              </button>
            </div>
          ) : (
            <form onSubmit={save} className="bg-surface border border-line rounded-lg p-5 max-w-lg">
              <div className="flex items-start gap-4">
                <div className="p-2.5 rounded-lg bg-brand/10 text-brand-fg">
                  <HandCoins size={20} />
                </div>
                <div className="flex-1 min-w-0">
                  <label htmlFor="serviceChargePercent" className="block text-[14px] font-[600] text-fg mb-1">
                    Service charge %
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="serviceChargePercent"
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "E" || e.key === "+") e.preventDefault(); }}
                      className="w-32 px-3 py-2 border border-line rounded-lg text-[14px] bg-surface text-fg focus:outline-none focus:ring-2 focus:ring-brand-fg"
                    />
                    <span className="text-[14px] text-fg-secondary">%</span>
                    <button
                      type="submit"
                      disabled={saving || invalid || n === saved}
                      className="ml-2 px-4 py-2 bg-brand text-on-brand rounded-lg text-[13px] font-[600] hover:bg-brand-hover disabled:opacity-50"
                    >
                      {saving ? "Saving..." : "Save"}
                    </button>
                  </div>
                  {invalid ? (
                    <p className="text-[12px] text-error mt-2">Enter a number from 0 to 100.</p>
                  ) : (
                    <p className="text-[12px] text-fg-muted mt-2">
                      {saved > 0 ? `Now ${saved}%. ` : "Now off. "}0 = no service charge (the cashier does not see the tick).
                    </p>
                  )}
                </div>
              </div>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}
