"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export type CartItem = { productId: string; variantKey: string; quantity: number };

function key(publicId: string) {
  return `twigigi-cart:${publicId}`;
}

export function readCart(publicId: string): CartItem[] {
  try {
    const value = JSON.parse(localStorage.getItem(key(publicId)) || "[]") as unknown;
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const productId = typeof row.productId === "string" ? row.productId : "";
      const variantKey = typeof row.variantKey === "string" ? row.variantKey : "";
      const quantity = Number(row.quantity);
      if (!productId || !Number.isInteger(quantity) || quantity < 1) return [];
      return [{ productId, variantKey, quantity }];
    });
  } catch {
    return [];
  }
}

export function writeCart(publicId: string, items: CartItem[]) {
  localStorage.setItem(key(publicId), JSON.stringify(items));
}

export function addCartItem(publicId: string, item: CartItem, cap: number) {
  const cart = readCart(publicId);
  const others = cart
    .filter((line) => line.productId === item.productId && line.variantKey !== item.variantKey)
    .reduce((sum, line) => sum + line.quantity, 0);
  const same = cart.find((line) => line.productId === item.productId && line.variantKey === item.variantKey);
  const room = Math.max(0, cap - others);
  const quantity = Math.min(room, (same?.quantity ?? 0) + Math.max(1, item.quantity));
  const next = cart.filter((line) => !(line.productId === item.productId && line.variantKey === item.variantKey));
  if (quantity > 0) next.push({ productId: item.productId, variantKey: item.variantKey, quantity });
  writeCart(publicId, next);
}

export function cartCount(publicId: string) {
  return readCart(publicId).reduce((sum, item) => sum + item.quantity, 0);
}

export function CartLink({ publicId, username }: { publicId: string; username: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const refresh = () => setCount(cartCount(publicId));
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [publicId]);
  return (
    <Link href={`/${username}/cart`} aria-label={count > 0 ? `Cart, ${count} items` : "Cart"} className="relative grid size-8 place-items-center rounded-full text-ink hover:bg-paper-deep">
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="20" r="1.3" />
        <circle cx="18" cy="20" r="1.3" />
        <path d="M3 4h2l2.2 11.2a1.5 1.5 0 0 0 1.5 1.2h8.8a1.5 1.5 0 0 0 1.5-1.2L21 8H7" />
      </svg>
      {count > 0 ? <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-forest px-1 text-[10px] leading-4 text-card">{count > 9 ? "9+" : count}</span> : null}
    </Link>
  );
}

export function AddToCart({
  publicId,
  username,
  productId,
  variantKey = "",
  quantity = 1,
  cap,
  label,
  tone = "solid",
}: {
  publicId: string;
  username: string;
  productId: string;
  variantKey?: string;
  quantity?: number;
  cap: number;
  label: string;
  tone?: "solid" | "ghost";
}) {
  return (
    <button
      type="button"
      onClick={() => {
        addCartItem(publicId, { productId, variantKey, quantity }, cap);
        window.location.assign(`/${username}/cart`);
      }}
      className={tone === "ghost"
        ? "flex h-14 w-full items-center justify-center rounded-2xl border border-line bg-card text-lg text-ink"
        : "flex h-14 w-full items-center justify-center rounded-2xl bg-forest text-lg text-card"}
    >
      {label}
    </button>
  );
}
