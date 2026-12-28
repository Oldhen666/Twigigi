"use client";

import Link from "next/link";
import { useState } from "react";
import { addCartItem } from "@/components/add-to-cart";
import { useReportBalloonSelection } from "@/components/balloon-demo";
import { formatMoney } from "@/lib/format";
import { hasSalePrice, salePercent } from "@/lib/sale-price";
import type { ProductOption, ProductVariant } from "@/lib/types";
import { resolveSelection, variantKey } from "@/lib/variants";

const COLOR_CHIPS: Record<string, string> = {
  blush: "#E8A0B0",
  sage: "#8EA57A",
  cream: "#F6E7C4",
  gold: "#D4A84B",
  navy: "#243E73",
  white: "#F7F4EF",
  ivory: "#F3E6C1",
  black: "#1C1915",
  pink: "#F4B6C2",
  red: "#C44536",
  coral: "#E07A5F",
  blue: "#3D6F9A",
  green: "#6B8F71",
  yellow: "#E2C044",
  purple: "#7A5C8A",
  lavender: "#C5B4D6",
  mint: "#A8CDB8",
  sand: "#E4D2B6",
  mocha: "#8C6A53",
  burgundy: "#7A3045",
};

function shortMoney(cents: number, currency: string) {
  if (cents % 100 === 0) return `$${cents / 100}`;
  return formatMoney(cents, currency).replace(/ [A-Z]{3}$/, "");
}

export function BuyPicker({
  username,
  slug,
  currency,
  priceCents,
  salePriceCents = null,
  buttonLabel,
  options,
  variants,
  samePrice,
  quantityAvailable,
  cartPublicId = "",
  productId = "",
  held = false,
  note = "",
  accent = "",
  children,
}: {
  username: string;
  slug: string;
  currency: string;
  priceCents: number;
  salePriceCents?: number | null;
  buttonLabel: string;
  options: ProductOption[];
  variants: ProductVariant[];
  samePrice: boolean;
  quantityAvailable: number | null;
  cartPublicId?: string;
  productId?: string;
  held?: boolean;
  note?: string;
  accent?: string;
  children?: React.ReactNode;
}) {
  const [selected, setSelected] = useState(() => options.map((option) => option.values[0] ?? ""));
  useReportBalloonSelection(options, selected);
  const cap = quantityAvailable == null ? 20 : Math.min(20, quantityAvailable);
  const [quantity, setQuantity] = useState(1);
  const selection = resolveSelection(
    { hasOptions: true, samePrice, options, variants, priceCents, salePriceCents },
    variantKey(selected),
  );
  const originalSelection = resolveSelection(
    { hasOptions: true, samePrice, options, variants, priceCents, salePriceCents: null },
    variantKey(selected),
  );
  const soldOut = cap < 1;
  const unavailable = !selection || !selection.available || selection.priceCents == null;
  const unit = selection?.priceCents ?? priceCents;
  const href = (() => {
    const params = new URLSearchParams();
    params.set("v", variantKey(selected));
    if (quantity > 1) params.set("qty", String(quantity));
    return `/${username}/${slug}/buy?${params.toString()}`;
  })();

  return (
    <>
      <div className="mt-4 space-y-4">
        {options.map((option, index) => {
          const chips = option.name.toLowerCase() === "color" ? option.values.map((value) => COLOR_CHIPS[value.toLowerCase()] ?? "") : [];
          const swatches = chips.length > 0 && chips.every(Boolean);
          const prices = option.values.map((value) => {
            const next = selected.map((item, itemIndex) => (itemIndex === index ? value : item));
            return resolveSelection(
              { hasOptions: true, samePrice, options, variants, priceCents, salePriceCents },
              variantKey(next),
            )?.priceCents ?? null;
          });
          const distinct = new Set(prices.filter((cents): cents is number => cents != null));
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
                const cents = prices[valueIndex];
                const choose = () => setSelected((current) => current.map((item, itemIndex) => (itemIndex === index ? value : item)));
                if (swatches) {
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      aria-label={value}
                      onClick={choose}
                      className={`flex w-16 flex-col items-center gap-1.5 rounded-2xl border px-1 py-2 text-xs ${active ? "border-forest bg-moss text-forest" : "border-line bg-white text-ink"}`}
                    >
                      <span className="h-10 w-10 rounded-full border border-black/10" style={{ backgroundColor: chips[valueIndex] }} />
                      {value}
                      {showPrice && cents != null ? <span>{shortMoney(cents, currency)}</span> : null}
                    </button>
                  );
                }
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={choose}
                    className={`rounded-full border px-3 py-1.5 text-sm ${active ? "border-forest bg-moss text-forest" : "border-line bg-white text-ink"}`}
                  >
                    {value}
                    {showPrice && cents != null ? <span className="ml-1.5">{shortMoney(cents, currency)}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
          );
        })}
        {soldOut ? null : (
          <div>
            <p className="text-sm font-medium">Quantity</p>
            <div className="mt-2 inline-flex items-center rounded-full border border-line">
              <button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((current) => Math.max(1, current - 1))} className="h-10 w-10 text-lg">
                −
              </button>
              <span className="w-8 text-center text-sm">{quantity}</span>
              <button type="button" aria-label="Increase quantity" onClick={() => setQuantity((current) => Math.min(cap, current + 1))} className="h-10 w-10 text-lg">
                +
              </button>
            </div>
          </div>
        )}
        {hasSalePrice(priceCents, salePriceCents) && originalSelection?.priceCents != null && originalSelection.priceCents > unit ? (
          <p className="flex flex-wrap items-baseline gap-3">
            <span className="font-serif text-3xl text-danger">{formatMoney(unit, currency)}</span>
            <span className="text-lg text-muted line-through decoration-red-600 decoration-2">{formatMoney(originalSelection.priceCents, currency)}</span>
            <span className="rounded-full bg-red-50 px-2 py-0.5 text-sm font-medium text-danger">
              Save {salePercent(priceCents, salePriceCents)}%
            </span>
          </p>
        ) : (
          <p className="font-serif text-3xl text-forest" style={accent ? { color: accent } : undefined}>{formatMoney(unit, currency)}</p>
        )}
      </div>
      {children}
      <div className="sticky bottom-0 z-10 -mx-5 mt-4 border-t border-line bg-card/95 px-4 py-3 backdrop-blur">
        {held || soldOut || unavailable ? (
          <span className="flex h-14 items-center justify-center rounded-2xl bg-paper-deep text-lg text-muted">
            {held ? "This file is not available" : soldOut ? "Sold out" : "Unavailable"}
          </span>
        ) : (
          <div className="space-y-2">
            {cartPublicId && productId ? (
              <button
                type="button"
                onClick={() => {
                  addCartItem(cartPublicId, { productId, variantKey: variantKey(selected), quantity }, Math.max(cap, 1));
                  window.location.assign(`/${username}/cart`);
                }}
                className="flex h-14 w-full items-center justify-center rounded-2xl border border-line bg-card text-lg text-ink"
              >
                Add to cart
              </button>
            ) : null}
            <Link href={href} style={accent ? { background: accent } : undefined} className="flex h-14 items-center justify-center rounded-2xl bg-forest text-lg text-card">
              {buttonLabel || "Buy now"}
            </Link>
          </div>
        )}
        {note ? <p className="mt-2 text-center text-sm text-muted">{note}</p> : null}
      </div>
    </>
  );
}
