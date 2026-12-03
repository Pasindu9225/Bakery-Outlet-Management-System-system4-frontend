import React, { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Clock, Search, X, Banknote } from "lucide-react";
import POSNavBar from "../component/POSNavBar.jsx";
import POSSidebar from "../component/POSSidebar.jsx";
import axios from "../services/api";
import { friendlyError } from "../utils/friendlyError";
import useOutletInfo from "../utils/useOutletInfo";
import { PayLaterReceipt } from "../component/print/ThermalPrint";

const money = (n) => `Rs. ${Number(n || 0).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cashierName = () => {
    const first = localStorage.getItem("firstName"), last = localStorage.getItem("lastName");
    return (first || last) ? `${first || ""} ${last || ""}`.trim() : (localStorage.getItem("userName") || "Cashier");
};

/**
 * POS Settlement (client 3 Dec): Pay Later bills. Unpaid bills are settled here by cash, card or bank transfer, all at
 * once or in parts; the money counts in this cashier's drawer today.
 */
export default function POSSettlement() {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [tab, setTab] = useState("UNPAID");
    const [q, setQ] = useState("");
    const [bills, setBills] = useState([]);
    const [loading, setLoading] = useState(false);
    const [open, setOpen] = useState(null);   // bill detail being settled / viewed
    const [methods, setMethods] = useState([]);
    const [pay, setPay] = useState({ amount: "", methodId: "", reference: "" });
    const [busy, setBusy] = useState(false);
    const [receipt, setReceipt] = useState(null);
    const outlet = useOutletInfo();

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const { data } = await axios.get(`/api/pos/v1/pay-later/bills`, { params: { status: tab, q: q.trim() || undefined } });
            setBills(data || []);
        } catch (err) {
            toast.error(friendlyError(err, "Could not load the Pay Later bills"));
        } finally {
            setLoading(false);
        }
    }, [tab, q]);

    useEffect(() => { load(); }, [tab]);   // eslint-disable-line
    useEffect(() => {
        axios.get(`/api/pos/v1/payment-methods`).then(({ data }) => {
            const ok = (data || []).filter((m) => ["CASH", "CARD", "BANK_TRANSFER"].includes(m.category));
            setMethods(ok);
        }).catch(() => {});
    }, []);

    const openBill = async (saleId) => {
        try {
            const { data } = await axios.get(`/api/pos/v1/pay-later/bills/${saleId}`);
            setOpen(data);
            const cash = methods.find((m) => m.category === "CASH");
            setPay({ amount: String(data.bill.balance), methodId: cash ? String(cash.paymentMethodId) : "", reference: "" });
        } catch (err) {
            toast.error(friendlyError(err, "Could not open the bill"));
        }
    };

    const method = methods.find((m) => String(m.paymentMethodId) === pay.methodId);
    const settle = async () => {
        const amount = parseFloat(pay.amount);
        if (!(amount > 0)) return toast.error("Enter the amount paid.");
        if (amount > open.bill.balance + 0.001) return toast.error(`The bill owes only ${money(open.bill.balance)}.`);
        if (!method) return toast.error("Choose how the customer paid.");
        if (method.category === "CARD" && !pay.reference.trim()) return toast.error("Enter the card transaction reference.");
        setBusy(true);
        try {
            const paidBefore = open.bill.settled;
            const { data } = await axios.post(`/api/pos/v1/pay-later/bills/${open.bill.saleId}/settle`, {
                amount, paymentMethodId: method.paymentMethodId, reference: pay.reference.trim() || null, cashierId: localStorage.getItem("userId"),
            });
            toast.success(data.bill.balance > 0 ? `Paid ${money(amount)}. Still owed: ${money(data.bill.balance)}.` : `Bill #${data.bill.saleId} is fully settled.`);
            setReceipt({
                saleId: data.bill.saleId, customerName: data.bill.customerName, customerPhone: data.bill.customerPhone,
                method: method.name, reference: pay.reference.trim() || null, cashierName: cashierName(),
                total: data.bill.total, paidBefore, amount, balance: data.bill.balance,
            });
            setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => { window.print(); setReceipt(null); })), 150);
            setOpen(null);
            load();
        } catch (err) {
            toast.error(friendlyError(err, "Could not save the payment"));
        } finally {
            setBusy(false);
        }
    };

    const owedTotal = bills.reduce((s, b) => s + Number(b.balance || 0), 0);
    const input = "w-full px-3 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none";
    return (
        <div className="flex bg-app h-screen overflow-hidden">
            <POSSidebar sidebarOpen={sidebarOpen} />
            <div className="flex-1 flex flex-col h-screen overflow-hidden">
                <POSNavBar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} activeSection="Settlement" />
                <main className="flex-1 overflow-y-auto p-4 md:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                        <div>
                            <h1 className="text-[20px] font-[600] text-fg flex items-center gap-2"><Clock size={20} /> Settlement</h1>
                            <p className="text-[13px] text-fg-secondary">Pay Later bills: settle what customers owe, all at once or in parts.</p>
                        </div>
                        <div className="flex gap-1 p-1 bg-subtle rounded-lg border border-line">
                            {[["UNPAID", "Unpaid"], ["SETTLED", "Settled"]].map(([k, label]) => (
                                <button key={k} type="button" onClick={() => setTab(k)}
                                    className={`px-4 py-1.5 rounded-md text-[14px] font-[500] ${tab === k ? "bg-surface text-brand-fg shadow-sm" : "text-fg-secondary hover:text-fg"}`}>
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex gap-2 mb-4 max-w-xl">
                        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") load(); }}
                            placeholder="Phone, name or bill number" className={input} />
                        <button type="button" onClick={load} className="px-4 bg-brand text-on-brand rounded-lg flex items-center gap-1 text-[14px]"><Search size={15} /> Search</button>
                    </div>

                    {tab === "UNPAID" && bills.length > 0 && (
                        <p className="text-[14px] text-fg mb-3"><b>{bills.length}</b> unpaid bill{bills.length === 1 ? "" : "s"}, owed in total <b className="text-warning">{money(owedTotal)}</b></p>
                    )}

                    <div className="bg-surface border border-line rounded-lg overflow-x-auto">
                        <table className="w-full text-[14px]">
                            <thead className="bg-subtle text-fg-secondary text-left">
                                <tr>
                                    <th className="px-3 py-2">Bill</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Customer</th>
                                    <th className="px-3 py-2">Phone</th><th className="px-3 py-2">Table</th><th className="px-3 py-2 text-right">Total</th>
                                    <th className="px-3 py-2 text-right">Paid</th><th className="px-3 py-2 text-right">Owed</th><th className="px-3 py-2"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading && <tr><td colSpan={9} className="px-3 py-6 text-center text-fg-secondary">Loading...</td></tr>}
                                {!loading && bills.length === 0 && <tr><td colSpan={9} className="px-3 py-6 text-center text-fg-secondary">{tab === "UNPAID" ? "No unpaid bills." : "No settled bills."}</td></tr>}
                                {!loading && bills.map((b) => (
                                    <tr key={b.saleId} className="border-t border-line">
                                        <td className="px-3 py-2 font-[500]">#{b.saleId}</td>
                                        <td className="px-3 py-2">{b.saleDate}</td>
                                        <td className="px-3 py-2">{b.customerName || "-"}</td>
                                        <td className="px-3 py-2">{b.customerPhone || "-"}</td>
                                        <td className="px-3 py-2">{b.tableName || "Counter"}</td>
                                        <td className="px-3 py-2 text-right">{money(b.total)}</td>
                                        <td className="px-3 py-2 text-right">{money(b.settled)}</td>
                                        <td className={`px-3 py-2 text-right font-[600] ${b.balance > 0 ? "text-warning" : "text-success"}`}>{money(b.balance)}</td>
                                        <td className="px-3 py-2 text-right">
                                            <button type="button" onClick={() => openBill(b.saleId)}
                                                className={`px-3 py-1.5 rounded-lg text-[13px] font-[500] ${b.balance > 0 ? "bg-brand text-on-brand" : "border border-line text-fg-secondary"}`}>
                                                {b.balance > 0 ? "Settle" : "View"}
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </main>
            </div>

            {open && (
                <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
                    <div className="bg-elevated rounded-lg shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6" role="dialog" aria-label="Settle bill">
                        <div className="flex items-center justify-between mb-3">
                            <h3 className="text-[18px] font-[600] text-fg">Bill #{open.bill.saleId}</h3>
                            <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="text-fg-secondary hover:text-fg"><X size={18} /></button>
                        </div>
                        <div className="text-[13px] text-fg-secondary space-y-0.5 mb-3">
                            <div><b className="text-fg">{open.bill.customerName}</b> · {open.bill.customerPhone}</div>
                            <div>{open.bill.saleDate} {open.bill.saleTime} · {open.bill.tableName || "Counter"} · Cashier {open.bill.cashierName || "-"}</div>
                            {open.bill.approvedBy && <div>Approved by {open.bill.approvedBy}</div>}
                        </div>
                        <div className="border border-line rounded-lg mb-3">
                            {open.items.map((i, k) => (
                                <div key={k} className="flex justify-between px-3 py-1.5 text-[13px] border-b border-line last:border-0">
                                    <span>{i.qty} x {i.productName}</span><span>{money(i.lineTotal)}</span>
                                </div>
                            ))}
                        </div>
                        <div className="text-[14px] space-y-1 mb-3">
                            <div className="flex justify-between"><span>Bill total</span><span>{money(open.bill.total)}</span></div>
                            <div className="flex justify-between"><span>Paid</span><span>{money(open.bill.settled)}</span></div>
                            <div className="flex justify-between font-[600] text-[16px]"><span>Owed</span><span className="text-warning">{money(open.bill.balance)}</span></div>
                        </div>
                        {open.payments.length > 0 && (
                            <div className="mb-3">
                                <h4 className="text-[13px] font-[500] text-fg mb-1">Payments</h4>
                                {open.payments.map((p) => (
                                    <div key={p.id} className="flex justify-between text-[12px] text-fg-secondary">
                                        <span>{p.paidOn} · {p.method}{p.reference ? ` (${p.reference})` : ""} · {p.cashierName}</span><span>{money(p.amount)}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                        {open.bill.balance > 0 && (
                            <div className="space-y-3 border-t border-line pt-3">
                                <div>
                                    <label className="block text-[13px] font-[500] text-fg mb-1">Paid by</label>
                                    <div className="grid grid-cols-3 gap-2">
                                        {methods.map((m) => (
                                            <button key={m.paymentMethodId} type="button" onClick={() => setPay((v) => ({ ...v, methodId: String(m.paymentMethodId) }))}
                                                className={`px-2 py-2 border rounded-lg text-[13px] ${pay.methodId === String(m.paymentMethodId) ? "border-brand-fg bg-brand/5 font-[500]" : "border-line"}`}>
                                                {m.name}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[13px] font-[500] text-fg mb-1">Amount paid (part payment allowed)</label>
                                    <input type="number" min="0" step="0.01" value={pay.amount} onChange={(e) => setPay((v) => ({ ...v, amount: e.target.value }))} className={input} />
                                </div>
                                {method && method.category !== "CASH" && (
                                    <div>
                                        <label className="block text-[13px] font-[500] text-fg mb-1">{method.category === "CARD" ? "Card transaction reference *" : "Transfer reference"}</label>
                                        <input value={pay.reference} onChange={(e) => setPay((v) => ({ ...v, reference: e.target.value }))} className={input} />
                                    </div>
                                )}
                                <button type="button" onClick={settle} disabled={busy}
                                    className="w-full py-3 bg-brand text-on-brand rounded-lg font-[600] flex items-center justify-center gap-2 disabled:opacity-50">
                                    <Banknote size={16} /> {busy ? "Saving..." : "Settle & Print Receipt"}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}
            {receipt && <PayLaterReceipt p={receipt} outlet={outlet} />}
        </div>
    );
}
