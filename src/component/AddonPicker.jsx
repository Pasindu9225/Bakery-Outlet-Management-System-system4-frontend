import React, { useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { addonsPerItem } from "../utils/addons";

/**
 * Pick the add-ons for ONE item (client 29 Nov): +/- per add-on, then Add. "No add-ons" adds the plain item.
 * product: { name, price, addons: [{ rawMaterialId, name, price }] }; qty: how many of the item are being added.
 */
export default function AddonPicker({ product, qty = 1, onConfirm, onCancel }) {
  const [counts, setCounts] = useState({});
  const list = (product.addons || []).map((a) => ({ ...a, qty: counts[a.rawMaterialId] || 0 }));
  const per = addonsPerItem(list);
  const change = (id, d) => setCounts((prev) => ({ ...prev, [id]: Math.max(0, Math.min(20, (prev[id] || 0) + d)) }));
  const each = (Number(product.price) || 0) + per;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label={`Add-ons for ${product.name}`}>
      <div className="bg-surface rounded-lg shadow-elevated w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <div className="min-w-0">
            <h3 className="text-[17px] font-[600] text-fg truncate">{product.name}</h3>
            <p className="text-[13px] text-fg-secondary">Add-ons for each item{qty > 1 ? ` (x${qty})` : ""}</p>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close" className="w-9 h-9 flex items-center justify-center rounded-md text-fg-secondary hover:bg-hover">
            <X size={18} />
          </button>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto divide-y divide-line">
          {list.map((a) => (
            <li key={a.rawMaterialId} className="flex items-center justify-between gap-3 px-5 py-3">
              <div className="min-w-0">
                <p className="text-[14px] font-[500] text-fg">{a.name}</p>
                <p className="text-[12px] text-fg-secondary">Rs. {Number(a.price).toFixed(2)}</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => change(a.rawMaterialId, -1)} disabled={a.qty === 0} aria-label={`Less ${a.name}`}
                  className="w-9 h-9 flex items-center justify-center border border-line rounded-md text-fg-secondary hover:bg-subtle disabled:opacity-40">
                  <Minus size={16} />
                </button>
                <span className="w-6 text-center text-[15px] font-[600] text-fg" aria-live="polite">{a.qty}</span>
                <button type="button" onClick={() => change(a.rawMaterialId, 1)} aria-label={`More ${a.name}`}
                  className="w-9 h-9 flex items-center justify-center border border-line rounded-md text-fg-secondary hover:bg-subtle">
                  <Plus size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className="px-5 py-4 border-t border-line space-y-3">
          <div className="flex justify-between text-[14px]">
            <span className="text-fg-secondary">Each item{per > 0 ? ` (add-ons Rs. ${per.toFixed(2)})` : ""}</span>
            <span className="font-[600] text-fg">Rs. {each.toFixed(2)}</span>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => onConfirm([])}
              className="flex-1 px-4 py-2.5 border border-line rounded-lg text-[14px] font-[500] text-fg hover:bg-subtle">
              No add-ons
            </button>
            <button type="button" onClick={() => onConfirm(list.filter((a) => a.qty > 0))} disabled={per === 0 && list.every((a) => a.qty === 0)}
              className="flex-1 px-4 py-2.5 bg-brand text-on-brand rounded-lg text-[14px] font-[600] hover:bg-brand-hover disabled:opacity-50">
              Add with add-ons
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
