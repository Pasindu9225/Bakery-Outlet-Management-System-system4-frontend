import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import AdminNavBar from "../component/AdminNavBar.jsx";
import AdminSidebar from "../component/AdminSidebar.jsx";
import axios from "../services/api";
import { friendlyError } from "../utils/friendlyError";

const money = (n) => `Rs. ${Number(n || 0).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const today = () => new Date().toISOString().slice(0, 10);
const daysOld = (d) => Math.max(0, Math.floor((Date.now() - new Date(`${d}T00:00:00`).getTime()) / 86400000));

/** Admin > Pay Later Report (client 3 Dec): what customers owe (by customer, with each bill's age) and the payments taken. */
export default function AdminPayLaterReport() {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [tab, setTab] = useState("owed");
    const [bills, setBills] = useState([]);
    const [payments, setPayments] = useState([]);
    const [from, setFrom] = useState(today().slice(0, 8) + "01");
    const [to, setTo] = useState(today());

    const loadOwed = () => axios.get(`/api/pos/v1/pay-later/bills`, { params: { status: "UNPAID" } })
        .then(({ data }) => setBills(data || [])).catch((e) => toast.error(friendlyError(e, "Could not load what customers owe")));
    const loadPaid = () => axios.get(`/api/pos/v1/pay-later/settlements`, { params: { from, to } })
        .then(({ data }) => setPayments(data || [])).catch((e) => toast.error(friendlyError(e, "Could not load the payments")));
    useEffect(() => { if (tab === "owed") loadOwed(); else loadPaid(); }, [tab]);   // eslint-disable-line

    // one block per customer, oldest bill first
    const byCustomer = Object.values(bills.reduce((acc, b) => {
        const k = b.customerPhone || `bill-${b.saleId}`;
        (acc[k] = acc[k] || { name: b.customerName, phone: b.customerPhone, bills: [], owed: 0 }).bills.push(b);
        acc[k].owed += Number(b.balance || 0);
        return acc;
    }, {})).sort((a, b) => b.owed - a.owed);
    const owedTotal = byCustomer.reduce((s, c) => s + c.owed, 0);
    const paidTotal = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const th = "px-3 py-2 text-left", td = "px-3 py-2";

    return (
        <div className="flex bg-app h-screen overflow-hidden">
            <AdminSidebar sidebarOpen={sidebarOpen} />
            <div className="flex-1 flex flex-col h-screen overflow-hidden">
                <AdminNavBar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} activeSection="Pay Later Report" />
                <main className="flex-1 overflow-y-auto p-4 md:p-6">
                    <h1 className="text-[20px] font-[600] text-fg mb-1">Pay Later Report</h1>
                    <p className="text-[13px] text-fg-secondary mb-4">Bills saved for customers who pay later, and the payments taken in POS Settlement.</p>
                    <div className="flex gap-1 p-1 bg-subtle rounded-lg border border-line w-fit mb-4">
                        {[["owed", "Outstanding"], ["paid", "Settlements"]].map(([k, l]) => (
                            <button key={k} type="button" onClick={() => setTab(k)}
                                className={`px-4 py-1.5 rounded-md text-[14px] font-[500] ${tab === k ? "bg-surface text-brand-fg shadow-sm" : "text-fg-secondary hover:text-fg"}`}>{l}</button>
                        ))}
                    </div>

                    {tab === "owed" ? (
                        <>
                            <p className="text-[14px] mb-3">{byCustomer.length} customer{byCustomer.length === 1 ? "" : "s"} owe <b className="text-warning">{money(owedTotal)}</b> on {bills.length} bill{bills.length === 1 ? "" : "s"}.</p>
                            <div className="bg-surface border border-line rounded-lg overflow-x-auto">
                                <table className="w-full text-[14px]">
                                    <thead className="bg-subtle text-fg-secondary"><tr>
                                        <th className={th}>Customer</th><th className={th}>Phone</th><th className={th}>Bill</th><th className={th}>Date</th>
                                        <th className={th}>Days old</th><th className={`${th} text-right`}>Total</th><th className={`${th} text-right`}>Paid</th><th className={`${th} text-right`}>Owed</th>
                                    </tr></thead>
                                    <tbody>
                                        {byCustomer.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-fg-secondary">Nothing is owed.</td></tr>}
                                        {byCustomer.map((c) => (
                                            <React.Fragment key={c.phone || c.bills[0].saleId}>
                                                {[...c.bills].reverse().map((b, i) => (
                                                    <tr key={b.saleId} className="border-t border-line">
                                                        <td className={`${td} font-[500]`}>{i === 0 ? c.name : ""}</td>
                                                        <td className={td}>{i === 0 ? c.phone : ""}</td>
                                                        <td className={td}>#{b.saleId}</td>
                                                        <td className={td}>{b.saleDate}</td>
                                                        <td className={`${td} ${daysOld(b.saleDate) > 30 ? "text-error font-[500]" : ""}`}>{daysOld(b.saleDate)}</td>
                                                        <td className={`${td} text-right`}>{money(b.total)}</td>
                                                        <td className={`${td} text-right`}>{money(b.settled)}</td>
                                                        <td className={`${td} text-right`}>{money(b.balance)}</td>
                                                    </tr>
                                                ))}
                                                <tr className="bg-subtle/60"><td colSpan={7} className={`${td} text-right text-fg-secondary`}>{c.name} owes</td><td className={`${td} text-right font-[600]`}>{money(c.owed)}</td></tr>
                                            </React.Fragment>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="flex flex-wrap items-end gap-2 mb-3">
                                <label className="text-[13px]">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="block px-3 py-2 border border-line rounded-lg" /></label>
                                <label className="text-[13px]">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="block px-3 py-2 border border-line rounded-lg" /></label>
                                <button type="button" onClick={loadPaid} className="px-4 py-2 bg-brand text-on-brand rounded-lg text-[14px]">Show</button>
                            </div>
                            <p className="text-[14px] mb-3">{payments.length} payment{payments.length === 1 ? "" : "s"}, <b>{money(paidTotal)}</b> in total.</p>
                            <div className="bg-surface border border-line rounded-lg overflow-x-auto">
                                <table className="w-full text-[14px]">
                                    <thead className="bg-subtle text-fg-secondary"><tr>
                                        <th className={th}>Date / time</th><th className={th}>Bill</th><th className={th}>Customer</th><th className={th}>Phone</th>
                                        <th className={th}>Paid by</th><th className={th}>Cashier</th><th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Still owed</th>
                                    </tr></thead>
                                    <tbody>
                                        {payments.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-fg-secondary">No payments in this period.</td></tr>}
                                        {payments.map((p) => (
                                            <tr key={p.id} className="border-t border-line">
                                                <td className={td}>{String(p.paidAt || p.paidOn).replace("T", " ").slice(0, 16)}</td>
                                                <td className={td}>#{p.saleId}</td>
                                                <td className={td}>{p.customerName}</td>
                                                <td className={td}>{p.customerPhone}</td>
                                                <td className={td}>{p.method}{p.reference ? ` (${p.reference})` : ""}</td>
                                                <td className={td}>{p.cashierName}</td>
                                                <td className={`${td} text-right`}>{money(p.amount)}</td>
                                                <td className={`${td} text-right`}>{money(p.balanceAfter)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </main>
            </div>
        </div>
    );
}
