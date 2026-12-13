"use client";

import { useState } from "react";
import { MAX_ADDONS, type ProductAddon } from "@/lib/addons";
import { ghostClass, inputClass } from "@/components/ui";

export function AddonsEditor({ initial }: { initial: ProductAddon[] }) {
  const [addons, setAddons] = useState<ProductAddon[]>(initial);
  const [seq, setSeq] = useState(initial.length + 1);
  const update = (id: string, patch: Partial<ProductAddon>) =>
    setAddons((cur) => cur.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  return (
    <section className="mt-8">
      <h2 className="font-serif text-2xl">Add-ons</h2>
      <p className="mt-2 text-sm text-muted">Optional extras buyers can add at checkout, each with its own price. Turn on “per each” for items buyers may want several of.</p>
      <input type="hidden" name="addonsJson" value={JSON.stringify(addons)} />
      <div className="mt-4 space-y-3">
        {addons.map((addon) => (
          <div key={addon.id} className="space-y-2 rounded-2xl border border-line bg-white p-4">
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_8rem_auto]">
              <input value={addon.label} onChange={(e) => update(addon.id, { label: e.target.value.slice(0, 80) })}
                placeholder="Add-on name" aria-label="Add-on name" className={inputClass} />
              <input value={addon.labelEs} onChange={(e) => update(addon.id, { labelEs: e.target.value.slice(0, 80) })}
                placeholder="Nombre en español" aria-label="Add-on name in Spanish" className={inputClass} />
              <input type="number" min={0} step="0.01" value={addon.priceCents / 100}
                onChange={(e) => update(addon.id, { priceCents: Math.max(0, Math.round((Number(e.target.value) || 0) * 100)) })}
                aria-label="Add-on price" className={inputClass} />
              <button type="button" onClick={() => setAddons((cur) => cur.filter((a) => a.id !== addon.id))} className="text-sm text-danger">Remove</button>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={addon.perEach} onChange={(e) => update(addon.id, { perEach: e.target.checked })} className="h-5 w-5 accent-forest" />
                Priced per each (buyer chooses quantity)
              </label>
              {addon.perEach ? (
                <label className="flex items-center gap-2">Max
                  <input type="number" min={1} max={99} value={addon.maxQty}
                    onChange={(e) => update(addon.id, { maxQty: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })}
                    aria-label="Maximum quantity" className={`${inputClass} w-20`} />
                </label>
              ) : null}
            </div>
          </div>
        ))}
        {addons.length < MAX_ADDONS ? (
          <button type="button" className={`${ghostClass} w-full bg-card`}
            onClick={() => { setAddons((cur) => [...cur, { id: `addon-${seq}`, label: "", labelEs: "", priceCents: 0, perEach: false, maxQty: 10 }]); setSeq(seq + 1); }}>
            Add an add-on
          </button>
        ) : null}
      </div>
    </section>
  );
}
