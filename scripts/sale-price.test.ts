import assert from "node:assert/strict";
import test from "node:test";
import {
  effectivePriceCents,
  effectiveVariantPriceCents,
  hasSalePrice,
  salePercent,
  salePriceProblem,
  saleRatio,
} from "../lib/sale-price.ts";
import { listingPrice } from "../lib/quote-price.ts";
import { resolveSelection } from "../lib/variants.ts";

test("sale ratio is null unless the sale price is lower than the regular price", () => {
  assert.equal(saleRatio(69900, 55900), 55900 / 69900);
  assert.equal(saleRatio(69900, 69900), null);
  assert.equal(saleRatio(69900, 79900), null);
  assert.equal(saleRatio(69900, null), null);
  assert.equal(saleRatio(null, 55900), null);
  assert.equal(saleRatio(0, 100), null);
  assert.equal(saleRatio(69900, 0), null);
});

test("effective prices apply the same ratio to every variant", () => {
  assert.equal(effectivePriceCents(69900, 55900), 55900);
  assert.equal(effectivePriceCents(69900, null), 69900);
  assert.equal(effectivePriceCents(69900, 69900), 69900);
  // 559/699 is not exactly 0.8, so variant sale prices round to the cent:
  // +soil 74900 -> 59899, +flowers 89800 -> 71814, full set 97300 -> 77812.
  assert.equal(effectiveVariantPriceCents(74900, 69900, 55900), 59899);
  assert.equal(effectiveVariantPriceCents(89800, 69900, 55900), 71814);
  assert.equal(effectiveVariantPriceCents(97300, 69900, 55900), 77812);
  assert.equal(effectiveVariantPriceCents(74900, 69900, null), 74900);
});

test("sale percent and validation", () => {
  assert.equal(salePercent(69900, 55900), 20);
  assert.equal(salePercent(10000, 7500), 25);
  assert.equal(salePercent(69900, null), null);
  assert.equal(hasSalePrice(69900, 55900), true);
  assert.equal(hasSalePrice(69900, 69900), false);
  assert.equal(salePriceProblem(69900, 55900), null);
  assert.equal(salePriceProblem(69900, null), null);
  assert.equal(salePriceProblem(69900, 69900), "Enter a sale price lower than the regular price.");
  assert.equal(salePriceProblem(69900, 40), "Enter a sale price of at least $0.50.");
});

test("listings and checkout show the sale price", () => {
  const product = {
    cta: "buy",
    priceCents: 69900,
    salePriceCents: 55900,
    currency: "CAD",
    samePrice: false,
    variants: [
      { key: "White", priceCents: 69900, available: true },
      { key: "White+soil", priceCents: 74900, available: true },
    ],
  };
  assert.equal(listingPrice(product), "$559.00–$598.99 CAD");
  assert.equal(listingPrice({ ...product, salePriceCents: null }), "$699.00–$749.00 CAD");
  const selection = resolveSelection(
    {
      hasOptions: true,
      samePrice: false,
      options: [{ name: "Type", values: ["White", "White+soil"] }],
      variants: product.variants.map((item) => ({ ...item, sku: "" })),
      priceCents: 69900,
      salePriceCents: 55900,
    },
    "White+soil",
  );
  assert.equal(selection?.priceCents, 59899);
});
