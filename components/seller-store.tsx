"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { toggleLikeAction } from "@/lib/actions";
import { groupsFor, isCategoryKind, listingTypes, matchesListing, type CategoryKind } from "@/lib/categories";
import { Stars } from "@/components/stars";
import { inputClass } from "@/components/ui";

export type ShopListing = {
  id: string;
  slug: string;
  title: string;
  priceLabel: string;
  ctaLabel: string;
  ctaHref: string;
  image: string;
  categoryKind: string;
  categoryGroup: string;
  category: string;
  demo: boolean;
  likes: number;
  liked: boolean;
};

export type ShopReview = {
  id: string;
  name: string;
  overall: number;
  body: string;
  when: string;
  productTitle: string;
  productHref: string;
  images: string[];
};

const selectClass = `${inputClass} h-10 text-sm`;

export function SellerStore({
  username,
  listings,
  reviews,
  reviewAverage,
  canLike,
  returnTo,
}: {
  username: string;
  listings: ShopListing[];
  reviews: ShopReview[];
  reviewAverage: number | null;
  canLike: boolean;
  returnTo: string;
}) {
  const [kind, setKind] = useState<CategoryKind | "">("");
  const [category, setCategory] = useState("");
  const [subcategory, setSubcategory] = useState("");
  const [query, setQuery] = useState("");
  const groups = kind ? groupsFor(kind) : [];
  const items = groups.find((row) => row.id === category)?.items ?? [];
  const categoryValue = groups.some((row) => row.id === category) ? category : "";
  const subcategoryValue = items.some((row) => row.id === subcategory) ? subcategory : "";
  const visible = listings.filter((item) =>
    matchesListing(item, { kind, category: categoryValue, subcategory: subcategoryValue, query }),
  );
  const detailed = listings.length > 6;
  const countLabel = listings.length === 1 ? "1 product" : `${listings.length} products`;
  const reviewLabel = reviews.length === 1 ? "1 review" : `${reviews.length} reviews`;

  return (
    <div className="mt-10">
      <section id="products" className="scroll-mt-6">
        <div className="flex items-end justify-between gap-3">
          <h2 className="font-serif text-3xl">Products</h2>
          <p className="text-sm text-muted">{countLabel}</p>
        </div>
        <div className="mt-3 flex gap-2 text-sm" role="tablist" aria-label="Listing type">
          {[{ id: "", label: "All" }, ...listingTypes.map((row) => ({ id: row.id, label: row.label === "Product" ? "Products" : "Services" }))].map((row) => {
            const selected = kind === row.id;
            return (
              <button
                key={row.label}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setKind(isCategoryKind(row.id) ? row.id : "");
                  setCategory("");
                  setSubcategory("");
                }}
                className={`h-9 rounded-full px-4 ${selected ? "bg-paper-deep font-medium text-ink" : "text-muted"}`}
              >
                {row.label}
              </button>
            );
          })}
        </div>
        {detailed ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search this shop"
              aria-label="Search this shop"
              className={selectClass}
            />
            <select
              key={kind || "none"}
              aria-label="Category"
              defaultValue=""
              disabled={!kind}
              onChange={(event) => {
                setCategory(event.target.value);
                setSubcategory("");
              }}
              className={`${selectClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <option value="">{kind ? "All categories" : "Choose a type first"}</option>
              {groups.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
            <select
              key={`${kind}:${categoryValue || "none"}`}
              aria-label="Subcategory"
              defaultValue=""
              disabled={!categoryValue}
              onChange={(event) => setSubcategory(event.target.value)}
              className={`${selectClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <option value="">{categoryValue ? "All subcategories" : "Choose a category first"}</option>
              {items.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {listings.length === 0 ? <p className="mt-6 text-muted">Nothing is for sale yet.</p> : null}
        {listings.length > 0 && visible.length === 0 ? <p className="mt-6 text-muted">Nothing matches.</p> : null}
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((product) => {
            const href = `/${username}/${product.slug}`;
            return (
              <li key={product.id} className="overflow-hidden rounded-3xl border border-line bg-card">
                <div className="relative">
                  <Link href={href} className="relative block aspect-[4/3] bg-paper-deep">
                    {product.image ? (
                      <Image src={product.image} alt={product.title} fill unoptimized={product.image.startsWith("/uploads/")} className="object-cover" sizes="(min-width: 1024px) 320px, (min-width: 640px) 50vw, 100vw" />
                    ) : null}
                  </Link>
                  <LikeControl product={product} canLike={canLike} returnTo={returnTo} />
                </div>
                <div className="p-4">
                  <p className="text-[11px] font-medium tracking-[0.14em] text-muted uppercase">
                    {product.categoryKind === "service" ? "Service" : "Product"}
                    {product.demo ? " · Demo" : ""}
                  </p>
                  <h3 className="mt-1 text-base font-semibold">
                    <Link href={href}>{product.title}</Link>
                  </h3>
                  <p className="mt-1 text-sm text-muted">{product.priceLabel}</p>
                  <Link href={`${href}/${product.ctaHref}`} className="mt-2 inline-flex text-sm font-medium text-forest underline-offset-2 hover:underline">
                    {product.ctaLabel}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {reviews.length > 0 ? (
      <section id="reviews" className="mt-12 scroll-mt-6 border-t border-line pt-8">
        <div className="flex items-end justify-between gap-4">
          <h2 className="font-serif text-3xl">Reviews</h2>
          {reviews.length > 0 && reviewAverage != null ? (
            <p className="flex items-center gap-1.5 text-sm text-forest">
              <Stars value={reviewAverage} />
              <span className="font-medium text-ink">{reviewAverage.toFixed(1)}</span>
              <span className="text-muted">({reviewLabel})</span>
            </p>
          ) : (
            <p className="text-sm text-muted">{reviewLabel}</p>
          )}
        </div>
        {reviews.length === 0 ? <p className="mt-6 text-muted">No reviews yet.</p> : null}
        <ul className="mt-4 space-y-4">
          {reviews.map((review) => (
            <li key={review.id} className="rounded-3xl border border-line bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium">{review.name}</p>
                <Stars value={review.overall} />
              </div>
              {review.productTitle ? (
                review.productHref ? (
                  <Link href={review.productHref} className="mt-1 inline-flex text-sm text-forest underline-offset-2 hover:underline">
                    {review.productTitle}
                  </Link>
                ) : (
                  <p className="mt-1 text-sm text-muted">{review.productTitle}</p>
                )
              ) : null}
              {review.body ? <p className="mt-2 text-sm leading-6">{review.body}</p> : null}
              {review.images.length > 0 ? (
                <div className="mt-3 flex gap-2">
                  {review.images.map((src) => (
                    <Image key={src} src={src} alt="" width={72} height={72} unoptimized={src.startsWith("/uploads/")} className="h-[72px] w-[72px] rounded-xl object-cover" />
                  ))}
                </div>
              ) : null}
              <p className="mt-2 text-xs text-muted">{review.when}</p>
            </li>
          ))}
        </ul>
      </section>
      ) : null}
    </div>
  );
}

function LikeControl({ product, canLike, returnTo }: { product: ShopListing; canLike: boolean; returnTo: string }) {
  const label = product.liked ? `Unlike ${product.title}` : `Like ${product.title}`;
  const face = (
    <>
      <HeartIcon filled={product.liked} />
      {product.likes > 0 ? <span className="text-sm leading-none text-ink">{product.likes}</span> : null}
    </>
  );
  if (!canLike) {
    return (
      <span className="absolute top-3 right-3 inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-card/95 px-3 text-muted shadow-sm">
        {face}
      </span>
    );
  }
  return (
    <form action={toggleLikeAction} className="absolute top-3 right-3">
      <input type="hidden" name="productId" value={product.id} />
      <input type="hidden" name="next" value={returnTo} />
      <button
        type="submit"
        aria-pressed={product.liked}
        aria-label={label}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 shadow-sm ${product.liked ? "bg-moss text-forest" : "bg-card/95 text-muted"}`}
      >
        {face}
      </button>
    </form>
  );
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden className="block">
      <path
        d="M12 20.5 10.6 19.2C5.4 14.5 2 11.6 2 8.1 2 5.2 4.2 3 7.1 3c1.7 0 3.3.8 4.9 2.3C13.6 3.8 15.2 3 16.9 3 19.8 3 22 5.2 22 8.1c0 3.5-3.4 6.4-8.6 11.1L12 20.5Z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
