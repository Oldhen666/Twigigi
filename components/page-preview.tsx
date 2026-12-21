"use client";

import { useState } from "react";
import { RichDescription } from "@/components/rich-description";
import { saleCurrency } from "@/lib/billing";
import { listingPrice, quotePriceFromForm, quotePriceLabel } from "@/lib/quote-price";
import { categoryLabel } from "@/lib/categories";
import { ctaCopy, formatMoney, pickupDetail, videoEmbed } from "@/lib/format";
import { hasSalePrice, salePercent } from "@/lib/sale-price";
import { normalizeVariants, resolveSelection, sanitizeOptions, variantKey } from "@/lib/variants";
import type { ProductOption, ProductVariant } from "@/lib/types";
import { normalizeQuoteForm } from "@/lib/quote-form";
import type { Cta } from "@/lib/types";
import { buttonClass } from "@/components/ui";
import { ImageCarousel } from "@/components/image-carousel";

const QUOTE_METHODS = [
  ["pickupEnabled", "Local pickup", "Customer picks it up"],
  ["deliveryEnabled", "Local delivery", "You deliver to the customer"],
  ["shippingEnabled", "Shipping", "Ship by mail or courier"],
  ["onsiteEnabled", "On-site service", "You go to the customer's location"],
  ["remoteEnabled", "Remote service", "Provided online or remotely"],
  ["atLocationEnabled", "At my location", "Customer comes to your business/location"],
] as const;

export type PagePreviewDraft = {
  title: string;
  brand: string;
  category: string;
  description: string;
  location: string;
  images: string[];
  priceLabel: string | null;
  originalPriceLabel: string | null;
  methods: { label: string; detail: string }[];
  ctaLabel: string;
  phone: string;
  videoUrl: string;
  quoteFields: { label: string; required: boolean; upload?: boolean; choices?: string[]; single?: boolean; date?: boolean }[];
  quoteTerms: string;
  sellerName: string;
  options: ProductOption[];
  variants: ProductVariant[];
  samePrice: boolean;
  priceCents: number | null;
  salePriceCents: number | null;
  currency: string;
};

function previewPrice(cta: Cta, formData: FormData): { label: string; original: string | null } {
  if (cta === "quote") {
    const priced = quotePriceFromForm(formData, saleCurrency({ cta, location: text(formData, "location") }), false);
    return { label: quotePriceLabel(priced.price), original: null };
  }
  const price = text(formData, "price");
  if (!/^\d+(\.\d{1,2})?$/.test(price)) return { label: cta === "buy" || cta === "file" ? "Add a price" : "Pricing on request", original: null };
  const regular = Math.round(Number(price) * 100);
  const saleRaw = text(formData, "salePrice");
  const sale = /^\d+(\.\d{1,2})?$/.test(saleRaw) ? Math.round(Number(saleRaw) * 100) : null;
  const currency = saleCurrency({ cta, location: text(formData, "location") });
  let variants: { priceCents: number; available?: boolean }[] = [];
  try {
    const parsed = JSON.parse(text(formData, "variantsJson") || "[]") as unknown;
    if (Array.isArray(parsed)) {
      variants = parsed
        .filter((item): item is { priceCents: number; available?: boolean } =>
          Boolean(item) && typeof item === "object" && Number.isInteger((item as { priceCents?: unknown }).priceCents))
        .map((item) => ({ priceCents: item.priceCents, available: item.available !== false }));
    }
  } catch { variants = []; }
  const base = { cta, priceCents: regular, currency, variants };
  const label = listingPrice({ ...base, salePriceCents: sale });
  const original = sale != null && sale >= 50 && sale < regular ? listingPrice({ ...base, salePriceCents: null }) : null;
  return { label, original: original && original !== label ? original : null };
}

export function readPagePreview(formData: FormData, images: string[], cta: Cta, sellerName: string): PagePreviewDraft {
  const title = text(formData, "title") || "Untitled";
  const methods =
    cta === "file"
      ? [{ label: "Digital file", detail: "Link and password are emailed after payment." }]
      : cta === "buy"
      ? [
          formData.get("pickupEnabled") === "on" ? { label: "Local pickup", detail: [leadPreview(text(formData, "pickupLeadHours")), pickupDetail(text(formData, "pickupNote"), text(formData, "pickupTime"))].filter(Boolean).join(" · ") } : null,
          formData.get("shippingEnabled") === "on"
            ? {
                label: "Delivery / Shipping",
                detail: [
                  text(formData, "shippingNote"),
                  text(formData, "shippingFee") ? `$${text(formData, "shippingFee")}` : "",
                  text(formData, "freeShippingOver") ? `Free shipping over $${text(formData, "freeShippingOver")}` : "",
                ].filter(Boolean).join(" · ") || "Delivery / Shipping",
              }
            : null,
        ].filter((item): item is { label: string; detail: string } => item !== null)
      : cta === "quote"
        ? QUOTE_METHODS.filter(([name]) => formData.get(name) === "on").map(([, label, detail]) => ({ label, detail }))
        : [];
  return {
    title,
    brand: cta === "contact" ? "" : text(formData, "brand"),
    category: cta === "contact" ? "" : categoryLabel(text(formData, "categoryKind"), text(formData, "categoryGroup"), text(formData, "category")),
    description: text(formData, "description"),
    location: text(formData, "location"),
    images,
    ...(() => { const p = previewPrice(cta, formData); return { priceLabel: p.label, originalPriceLabel: p.original }; })(),
    methods,
    ctaLabel: ctaCopy(cta).label,
    phone: text(formData, "contactPhone"),
    videoUrl: text(formData, "videoUrl"),
    quoteFields: cta === "quote" ? quoteFields(text(formData, "quoteFormJson")) : [],
    quoteTerms: cta === "quote" ? quoteTerms(text(formData, "quoteFormJson")) : "",
    sellerName,
    ...previewOptions(cta, formData),
  };
}

export function PagePreview({ draft }: { draft: PagePreviewDraft }) {
  const embed = videoEmbed(draft.videoUrl || null);
  return (
    <div className="mt-6">
      <p className="text-sm text-muted">This is what customers see. Nothing is published yet.</p>
      <article className="mt-4 overflow-hidden rounded-[28px] border border-line bg-card shadow-[0_24px_50px_rgba(28,25,21,0.08)]">
        {draft.images.length > 0 ? (
          <ImageCarousel images={draft.images.map((src) => ({ src, alt: "" }))} />
        ) : (
          <div className="grid aspect-square place-items-center bg-paper-deep text-sm text-muted">No photo yet</div>
        )}
        <div className="px-5 pt-4">
          {draft.location ? <p className="text-xs uppercase tracking-[0.16em] text-muted">{draft.location}</p> : null}
          <h2 className="mt-2 font-serif text-4xl leading-tight">{draft.title}</h2>
          {draft.category ? <p className="mt-2 text-sm text-muted">{draft.category}</p> : null}
          {draft.brand ? (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">Brand</p>
              <p className="mt-1 text-sm">{draft.brand}</p>
            </div>
          ) : null}
          {draft.options.length > 0 ? (
            <PreviewOptions draft={draft} />
          ) : draft.priceLabel ? (
            <p className="mt-2 flex flex-wrap items-baseline gap-3">
              <span className="font-serif text-3xl text-forest">{draft.priceLabel}</span>
              {draft.originalPriceLabel ? (
                <span className="font-serif text-xl text-muted line-through decoration-red-600 decoration-2">{draft.originalPriceLabel}</span>
              ) : null}
            </p>
          ) : null}
          {draft.methods.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {draft.methods.map((method) => (
                <li key={method.label} className="rounded-full bg-moss px-3 py-1 text-sm text-forest">
                  {method.label}
                </li>
              ))}
            </ul>
          ) : null}
          {draft.sellerName ? <p className="mt-3 text-sm text-muted">Sold by {draft.sellerName}</p> : null}
        </div>
        <div className="mt-4 border-t border-line px-4 py-3">
          <div className="flex h-14 items-center justify-center rounded-2xl bg-forest text-lg text-card">{draft.ctaLabel}</div>
        </div>
        <div className="space-y-4 px-5 py-5">
          {draft.description ? <RichDescription text={draft.description} /> : <p className="text-sm text-muted">No description yet.</p>}
          {embed ? (
            <div className="relative aspect-video overflow-hidden rounded-2xl bg-paper-deep">
              <iframe src={embed} title="Video preview" className="absolute inset-0 h-full w-full" allowFullScreen />
            </div>
          ) : null}
          {draft.phone ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">Contact</p>
              <p className="mt-1 text-sm text-forest">{draft.phone}</p>
            </div>
          ) : null}
        </div>
      </article>
      {draft.quoteFields.length > 0 ? (
        <div className="mt-4 rounded-[28px] border border-line bg-card p-5">
          <h2 className="font-serif text-3xl">Get a quote</h2>
          {draft.brand ? (
            <>
              <p className="mt-4 text-xs font-medium uppercase tracking-[0.14em] text-muted">Service/product provider</p>
              <p className="mt-1 text-sm">{draft.brand}</p>
            </>
          ) : null}
          <div className="mt-4 space-y-3">
            {draft.quoteFields.map((field) => (
              <div key={field.label}>
                <p className="mb-1.5 text-sm font-medium">
                  {field.label}
                  {field.required ? <span className="text-danger"> *</span> : null}
                </p>
                {field.upload ? (
                  <>
                    <div className="flex gap-2">
                      <button type="button" tabIndex={-1} className={`${buttonClass} flex-1`}>
                        Upload
                      </button>
                      <button type="button" tabIndex={-1} className={`${buttonClass} flex-1`}>
                        Camera
                      </button>
                    </div>
                    <p className="mt-2 text-sm text-muted">No file chosen</p>
                    <p className="mt-1 text-sm text-muted">Upload or camera. PNG, JPG, Word, or PDF. Up to 4 files, 5 MB each.</p>
                  </>
                ) : field.choices && field.choices.length > 0 ? (
                  <div className="space-y-2">
                    {field.choices.map((choice) => (
                      <p key={choice} className="flex items-center gap-2 text-sm">
                        <span className={`grid size-5 place-items-center border border-line bg-white ${field.single ? "rounded-full" : "rounded"}`} />
                        {choice}
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="flex h-12 items-center rounded-xl border border-line bg-white px-3 text-sm text-muted">{field.date ? "mm/dd/yyyy" : ""}</div>
                )}
              </div>
            ))}
          </div>
          {draft.quoteTerms ? <p className="mt-4 text-sm text-muted">{draft.quoteTerms}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function previewOptions(cta: Cta, formData: FormData) {
  const currency = saleCurrency({ cta, location: text(formData, "location") });
  const price = text(formData, "price");
  const priceCents = /^\d+(\.\d{1,2})?$/.test(price) ? Math.round(Number(price) * 100) : null;
  const saleRaw = text(formData, "salePrice");
  const salePriceCents = /^\d+(\.\d{1,2})?$/.test(saleRaw) ? Math.round(Number(saleRaw) * 100) : null;
  const empty = { options: [] as ProductOption[], variants: [] as ProductVariant[], samePrice: true, priceCents, salePriceCents, currency };
  if (cta !== "buy" && cta !== "file") return empty;
  let options: ProductOption[] = [];
  try { options = sanitizeOptions(JSON.parse(text(formData, "optionsJson") || "[]")); } catch { options = []; }
  if (options.length === 0) return empty;
  let rawVariants: unknown = [];
  try { rawVariants = JSON.parse(text(formData, "variantsJson") || "[]"); } catch { rawVariants = []; }
  return {
    options,
    variants: normalizeVariants(options, rawVariants, priceCents ?? 0),
    samePrice: text(formData, "samePrice") !== "0",
    priceCents,
    salePriceCents,
    currency,
  };
}

const COLOR_CHIPS: Record<string, string> = {
  blush: "#E8A0B0", sage: "#8EA57A", cream: "#F6E7C4", gold: "#D4A84B", navy: "#243E73",
  white: "#F7F4EF", ivory: "#F3E6C1", black: "#1C1915", pink: "#F4B6C2", red: "#C44536",
  coral: "#E07A5F", blue: "#3D6F9A", green: "#6B8F71", yellow: "#E2C044", purple: "#7A5C8A",
  lavender: "#C5B4D6", mint: "#A8CDB8", sand: "#E4D2B6", mocha: "#8C6A53", burgundy: "#7A3045",
};

function shortMoney(cents: number, currency: string) {
  if (cents % 100 === 0) return `$${cents / 100}`;
  return formatMoney(cents, currency).replace(/ [A-Z]{3}$/, "");
}

// Read-only replica of the public BuyPicker options, so sellers see exactly
// what buyers pick and what each combination costs.
function PreviewOptions({ draft }: { draft: PagePreviewDraft }) {
  const { options, variants, samePrice, priceCents, salePriceCents, currency } = draft;
  const [selected, setSelected] = useState(() => options.map((option) => option.values[0] ?? ""));
  if (options.length === 0 || priceCents == null) return null;
  const selection = resolveSelection({ hasOptions: true, samePrice, options, variants, priceCents, salePriceCents }, variantKey(selected));
  const original = resolveSelection({ hasOptions: true, samePrice, options, variants, priceCents, salePriceCents: null }, variantKey(selected));
  const unit = selection?.priceCents ?? priceCents;
  const unavailable = !selection || !selection.available;
  return (
    <div className="mt-4 space-y-4">
      {options.map((option, index) => {
        const chips = option.name.toLowerCase() === "color" ? option.values.map((value) => COLOR_CHIPS[value.toLowerCase()] ?? "") : [];
        const swatches = chips.length > 0 && chips.every(Boolean);
        const rows = option.values.map((value) => {
          const next = selected.map((item, itemIndex) => (itemIndex === index ? value : item));
          return resolveSelection({ hasOptions: true, samePrice, options, variants, priceCents, salePriceCents }, variantKey(next));
        });
        const distinct = new Set(rows.map((row) => row?.priceCents).filter((cents): cents is number => cents != null));
        const showPrice = !samePrice && distinct.size > 1;
        return (
          <div key={option.name}>
            <p className="text-sm font-medium">
              {option.name}
              {swatches && selected[index] ? <span className="font-normal text-muted"> · {selected[index]}</span> : null}
            </p>
            <div className={`mt-2 flex ${swatches ? "gap-2 overflow-x-auto" : "flex-wrap gap-2"}`}>
              {option.values.map((value, valueIndex) => {
                const active = selected[index] === value;
                const row = rows[valueIndex];
                const cents = row?.priceCents ?? null;
                const off = !samePrice && row != null && !row.available;
                const choose = () => setSelected((current) => current.map((item, itemIndex) => (itemIndex === index ? value : item)));
                if (swatches) {
                  return (
                    <button key={value} type="button" aria-pressed={active} aria-label={value} disabled={off} onClick={choose}
                      className={`flex w-16 flex-col items-center gap-1.5 rounded-2xl border px-1 py-2 text-xs ${active ? "border-forest bg-moss text-forest" : "border-line bg-white text-ink"} ${off ? "cursor-not-allowed opacity-40 line-through" : ""}`}>
                      <span className="h-10 w-10 rounded-full border border-black/10" style={{ backgroundColor: chips[valueIndex] }} />
                      {value}
                      {showPrice && cents != null ? <span>{shortMoney(cents, currency)}</span> : null}
                    </button>
                  );
                }
                return (
                  <button key={value} type="button" aria-pressed={active} disabled={off} onClick={choose}
                    className={`rounded-full border px-3 py-1.5 text-sm ${active ? "border-forest bg-moss text-forest" : "border-line bg-white text-ink"} ${off ? "cursor-not-allowed opacity-40 line-through" : ""}`}>
                    {value}
                    {showPrice && cents != null ? <span className="ml-1.5">{shortMoney(cents, currency)}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {unavailable ? (
        <p className="font-serif text-3xl text-muted">Unavailable</p>
      ) : hasSalePrice(priceCents, salePriceCents) && original?.priceCents != null && original.priceCents > unit ? (
        <p className="flex flex-wrap items-baseline gap-3">
          <span className="font-serif text-3xl text-danger">{formatMoney(unit, currency)}</span>
          <span className="text-lg text-muted line-through decoration-red-600 decoration-2">{formatMoney(original.priceCents, currency)}</span>
          <span className="rounded-full bg-red-50 px-2 py-0.5 text-sm font-medium text-danger">Save {salePercent(priceCents, salePriceCents)}%</span>
        </p>
      ) : (
        <p className="font-serif text-3xl text-forest">{formatMoney(unit, currency)}</p>
      )}
    </div>
  );
}

function quoteFields(raw: string) {
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  const form = normalizeQuoteForm(parsed);
  const fields: { label: string; required: boolean; upload?: boolean; choices?: string[]; single?: boolean; date?: boolean }[] = [];
  if (form.askName) fields.push({ label: "Name", required: true });
  fields.push({ label: "Email", required: true });
  if (form.askPhone) fields.push({ label: "Phone", required: true });
  if (form.askCompany) fields.push({ label: "Company", required: false });
  if (form.askAddress) fields.push({ label: "Address", required: true });
  if (form.askQuantity) fields.push({ label: "Quantity", required: true });
  for (const question of form.questions) {
    fields.push({
      label: question.label,
      required: question.required,
      choices: question.answer === "checks" || question.answer === "choice" ? question.choices : undefined,
      single: question.answer === "choice",
      date: question.answer === "date",
      upload: question.answer === "file",
    });
  }
  if (!form.questions.some((question) => question.answer === "file")) {
    fields.push({ label: "Additional documentation", required: false, upload: true });
  }
  return fields;
}

function quoteTerms(raw: string) {
  try {
    return normalizeQuoteForm(raw ? JSON.parse(raw) : null).terms;
  } catch {
    return "";
  }
}

function leadPreview(raw: string) {
  const hours = Number(raw);
  return Number.isInteger(hours) && hours > 0 ? `Order at least ${hours} hours ahead.` : "";
}

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}
