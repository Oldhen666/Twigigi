/**
 * Sale (discount) price helpers.
 *
 * A product stores its regular price in `priceCents` and, optionally, a
 * lower sale price in `salePriceCents`. The sale is stored as an absolute
 * price (what the seller types), not a percent, so the storefront always
 * shows the exact number the seller set. Variant prices are stored as
 * regular prices; their sale prices are derived by applying the same
 * sale ratio, so a "20% off" sale discounts every combination by 20%.
 */

export function saleRatio(priceCents: number | null, salePriceCents: number | null): number | null {
  if (priceCents == null || salePriceCents == null) return null;
  if (!Number.isInteger(priceCents) || !Number.isInteger(salePriceCents)) return null;
  if (priceCents <= 0 || salePriceCents <= 0) return null;
  if (salePriceCents >= priceCents) return null;
  return salePriceCents / priceCents;
}

export function hasSalePrice(priceCents: number | null, salePriceCents: number | null): boolean {
  return saleRatio(priceCents, salePriceCents) !== null;
}

/** The price a buyer actually pays for the base product. */
export function effectivePriceCents(priceCents: number | null, salePriceCents: number | null): number | null {
  if (priceCents == null) return null;
  const ratio = saleRatio(priceCents, salePriceCents);
  if (ratio === null) return priceCents;
  return salePriceCents as number;
}

/** The price a buyer actually pays for one variant combination. */
export function effectiveVariantPriceCents(
  variantPriceCents: number,
  priceCents: number | null,
  salePriceCents: number | null,
): number {
  const ratio = saleRatio(priceCents, salePriceCents);
  if (ratio === null) return variantPriceCents;
  return Math.max(0, Math.round(variantPriceCents * ratio));
}

/** Whole-percent discount, e.g. 20 for "20% off". Null when there is no sale. */
export function salePercent(priceCents: number | null, salePriceCents: number | null): number | null {
  const ratio = saleRatio(priceCents, salePriceCents);
  if (ratio === null) return null;
  return Math.round((1 - ratio) * 100);
}

/** Validate a sale price typed by the seller. Returns an error string or null. */
export function salePriceProblem(priceCents: number | null, salePriceCents: number | null): string | null {
  if (salePriceCents == null) return null;
  if (priceCents == null) return "Set a regular price first.";
  if (salePriceCents < 50) return "Enter a sale price of at least $0.50.";
  if (salePriceCents >= priceCents) return "Enter a sale price lower than the regular price.";
  return null;
}
