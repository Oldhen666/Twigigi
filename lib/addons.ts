export type ProductAddon = {
  id: string; label: string; labelEs: string; priceCents: number; perEach: boolean; maxQty: number;
};
export type OrderAddonLine = {
  id: string; label: string; unitCents: number; quantity: number; subtotalCents: number;
};
export const MAX_ADDONS = 12;

export function normalizeAddons(value: unknown): ProductAddon[] {
  const rows = Array.isArray(value) ? value : [];
  return rows.slice(0, MAX_ADDONS).map((item, index) => {
    const r = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const price = typeof r.priceCents === "number" ? r.priceCents : Number(r.priceCents ?? 0);
    const maxQty = typeof r.maxQty === "number" ? r.maxQty : Number(r.maxQty ?? 1);
    return {
      id: typeof r.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(r.id) ? r.id : `addon-${index + 1}`,
      label: typeof r.label === "string" ? r.label.trim().slice(0, 80) : "",
      labelEs: typeof r.labelEs === "string" ? r.labelEs.trim().slice(0, 80) : "",
      priceCents: Number.isFinite(price) ? Math.max(0, Math.min(10000000, Math.round(price))) : 0,
      perEach: r.perEach === true,
      maxQty: Number.isFinite(maxQty) ? Math.max(1, Math.min(99, Math.round(maxQty))) : 1,
    };
  }).filter((a) => a.label);
}
export function parseAddons(raw: string): ProductAddon[] {
  try { return normalizeAddons(JSON.parse(raw || "[]")); } catch { return []; }
}
/** Read buyer selection from form fields addon_<id>=1 and addonqty_<id>=n. Prices always come from the product, never the form. */
export function selectAddons(addons: ProductAddon[], get: (name: string) => string | null): OrderAddonLine[] {
  const lines: OrderAddonLine[] = [];
  for (const addon of addons) {
    if (get(`addon_${addon.id}`) !== "1") continue;
    let quantity = 1;
    if (addon.perEach) {
      const raw = Number(get(`addonqty_${addon.id}`) ?? "1");
      quantity = Number.isFinite(raw) ? Math.max(1, Math.min(addon.maxQty, Math.round(raw))) : 1;
    }
    lines.push({ id: addon.id, label: addon.label, unitCents: addon.priceCents, quantity, subtotalCents: addon.priceCents * quantity });
  }
  return lines;
}
export function addonsTotalCents(lines: OrderAddonLine[]) {
  return lines.reduce((sum, l) => sum + l.subtotalCents, 0);
}
export function parseOrderAddons(raw: string): OrderAddonLine[] {
  try {
    const rows = JSON.parse(raw || "[]");
    if (!Array.isArray(rows)) return [];
    return rows.map((item) => {
      const r = item && typeof item === "object" ? item as Record<string, unknown> : {};
      const unit = Math.max(0, Math.round(Number(r.unitCents ?? 0)) || 0);
      const qty = Math.max(1, Math.min(99, Math.round(Number(r.quantity ?? 1)) || 1));
      return { id: String(r.id ?? ""), label: String(r.label ?? "").slice(0, 80), unitCents: unit, quantity: qty, subtotalCents: unit * qty };
    }).filter((l) => l.label);
  } catch { return []; }
}
