import React, { useState } from "react";
import toast from "react-hot-toast";
import { Clock, Search, X } from "lucide-react";
import axios from "../services/api";
import { friendlyError } from "../utils/friendlyError";

/**
 * Pay Later (client 3 Dec): the customer who will pay this bill later, and the Manager's code that approves it.
 * A registered customer is found by phone; a new one is saved as a customer. onProceed({ name, phone, managerCode })
 * then saves the bill (unpaid); it is settled later in POS Settlement.
 */
export default function PayLaterPopup({ total, onClose, onProceed }) {
    const [f, setF] = useState({ phone: "", name: "", idCardNumber: "", email: "", address: "", managerCode: "" });
    const [found, setFound] = useState(null);   // the registered customer, when the phone is known
    const [busy, setBusy] = useState(false);
    const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
    const validPhone = /^\d{10}$/.test(f.phone.trim());

    const search = async () => {
        if (!validPhone) { toast.error("Enter the 10-digit phone number, e.g. 0771234567."); return; }
        try {
            const { data } = await axios.get(`/api/pos/v1/customers/lookup`, { params: { phone: f.phone.trim() } });
            setFound(data);
            setF((v) => ({ ...v, name: data.name || "", idCardNumber: data.idCardNumber || "", email: data.email || "", address: data.address || "" }));
        } catch (err) {
            setFound(null);
            if (err?.response?.status === 404) toast("New customer: fill in the details below.");
            else toast.error(friendlyError(err, "Could not search the customer"));
        }
    };

    const proceed = async () => {
        if (!validPhone) { toast.error("Enter the 10-digit phone number."); return; }
        if (!found && !f.name.trim()) { toast.error("Enter the customer's name."); return; }
        if (!f.managerCode.trim()) { toast.error("A Pay Later bill needs a Manager's code."); return; }
        setBusy(true);
        try {
            const { data } = await axios.post(`/api/pos/v1/pay-later/customer`, {
                phone: f.phone.trim(), name: f.name.trim(), idCardNumber: f.idCardNumber.trim(), email: f.email.trim(), address: f.address.trim(),
            });
            await onProceed({ name: data.name, phone: data.contactNumber, managerCode: f.managerCode.trim() });
        } catch (err) {
            toast.error(friendlyError(err, "Could not save the customer"));
        } finally {
            setBusy(false);
        }
    };

    const input = "w-full px-3 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none disabled:bg-subtle";
    return (
        <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[10000] flex items-center justify-center p-4">
            <div className="bg-elevated rounded-lg shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6" role="dialog" aria-label="Pay Later">
                <div className="flex items-center justify-between mb-1">
                    <h3 className="text-[18px] font-[600] text-fg flex items-center gap-2"><Clock size={18} /> Pay Later</h3>
                    <button type="button" onClick={onClose} aria-label="Close" className="text-fg-secondary hover:text-fg"><X size={18} /></button>
                </div>
                <p className="text-[13px] text-fg-secondary mb-4">The bill (Rs. {Number(total || 0).toFixed(2)}) is saved for this customer, unpaid. It is settled later in POS Settlement.</p>

                <label className="block text-[13px] font-[500] text-fg mb-1">Phone number *</label>
                <div className="flex gap-2 mb-1">
                    <input type="tel" autoFocus value={f.phone} onChange={(e) => { setFound(null); set("phone")(e); }}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }}
                        placeholder="e.g. 0771234567" className={input} />
                    <button type="button" onClick={search} className="px-3 border border-line rounded-lg text-fg-secondary hover:bg-subtle flex items-center gap-1 text-[14px]">
                        <Search size={15} /> Search
                    </button>
                </div>
                {found && <p className="text-[12px] text-success mb-2">Registered customer: {found.name}</p>}

                <div className="space-y-3 mt-3">
                    <div>
                        <label className="block text-[13px] font-[500] text-fg mb-1">Name *</label>
                        <input value={f.name} onChange={set("name")} disabled={!!found} className={input} />
                    </div>
                    <div>
                        <label className="block text-[13px] font-[500] text-fg mb-1">NIC</label>
                        <input value={f.idCardNumber} onChange={set("idCardNumber")} disabled={!!found} className={input} />
                    </div>
                    <div>
                        <label className="block text-[13px] font-[500] text-fg mb-1">Email</label>
                        <input type="email" value={f.email} onChange={set("email")} disabled={!!(found && found.email)} className={input} />
                    </div>
                    <div>
                        <label className="block text-[13px] font-[500] text-fg mb-1">Address</label>
                        <input value={f.address} onChange={set("address")} disabled={!!(found && found.address)} className={input} />
                    </div>
                    <div>
                        <label className="block text-[13px] font-[500] text-fg mb-1">Manager's code *</label>
                        <input type="password" value={f.managerCode} onChange={set("managerCode")} autoComplete="off"
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); proceed(); } }} className={input} />
                    </div>
                </div>

                <div className="flex gap-3 mt-5">
                    <button type="button" onClick={onClose} className="flex-1 px-4 py-3 border border-line text-fg-secondary rounded-lg hover:bg-subtle">Cancel</button>
                    <button type="button" onClick={proceed} disabled={busy}
                        className="flex-1 px-4 py-3 bg-warning-solid text-on-brand rounded-lg font-[500] disabled:opacity-50 flex items-center justify-center gap-2">
                        <Clock size={16} /> {busy ? "Saving..." : "Proceed"}
                    </button>
                </div>
            </div>
        </div>
    );
}

/** The "Pay Later" button on a settle screen. */
export function PayLaterButton({ onClick, disabled }) {
    return (
        <button type="button" onClick={onClick} disabled={disabled}
            title="Save the bill for a customer who pays later (needs a Manager's code)"
            className="w-full py-3 border border-warning text-warning rounded-lg hover:bg-warning/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-[500] flex items-center justify-center gap-2">
            <Clock size={16} /> Pay Later
        </button>
    );
}
