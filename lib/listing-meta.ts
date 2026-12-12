import { appUrl } from "@/lib/format";
import { effectivePriceCents, effectiveVariantPriceCents } from "@/lib/sale-price";
import { quotePriceFromProduct, quotePriceReady } from "@/lib/quote-price";
import { descriptionPlain } from "@/lib/rich-text";

type PriceSource = {
  priceCents: number | null;
  salePriceCents?: number | null;
  samePrice?: boolean;
  variants?: { priceCents: number; available?: boolean }[];
};

type StockSource = {
  cta: string;
  quantityAvailable: number | null;
  hasOptions?: boolean;
  variants?: { available?: boolean }[];
};

export function startingPriceCents(product: PriceSource) {
  const sale = product.salePriceCents ?? null;
  if (product.samePrice === false) {
    const prices = (product.variants ?? [])
      .filter((item) => item.available !== false && Number.isInteger(item.priceCents) && item.priceCents > 0)
      .map((item) => effectiveVariantPriceCents(item.priceCents, product.priceCents, sale));
    if (prices.length > 0) return Math.min(...prices);
  }
  const effective = effectivePriceCents(product.priceCents, sale);
  return effective != null && effective > 0 ? effective : null;
}
/** Starting price before any sale, for feeds that show both prices. */
export function regularStartingPriceCents(product: PriceSource) {
  if (product.samePrice === false) {
    const prices = (product.variants ?? [])
      .filter((item) => item.available !== false && Number.isInteger(item.priceCents) && item.priceCents > 0)
      .map((item) => item.priceCents);
    if (prices.length > 0) return Math.min(...prices);
  }
  return product.priceCents != null && product.priceCents > 0 ? product.priceCents : null;
}

export function priceAmount(cents: number) {
  return (cents / 100).toFixed(2);
}

export function priceCurrency(currency: string) {
  return currency.trim().toUpperCase() === "USD" ? "USD" : "CAD";
}

export function catalogPrice(cents: number, currency: string) {
  return `${priceAmount(cents)} ${priceCurrency(currency)}`;
}

/** Stock is tracked for Buy Now and file listings. Null quantity means unlimited. */
export function listingInStock(product: StockSource) {
  if (product.cta !== "buy" && product.cta !== "file") return true;
  if (product.quantityAvailable === 0) return false;
  const variants = product.variants ?? [];
  if (product.hasOptions && variants.length > 0 && variants.every((item) => item.available === false)) return false;
  return true;
}

export function offerAvailability(product: StockSource) {
  return listingInStock(product) ? "https://schema.org/InStock" : "https://schema.org/OutOfStock";
}

export function feedAvailability(product: StockSource) {
  return listingInStock(product) ? "in stock" : "out of stock";
}

export function absoluteAsset(src: string) {
  if (/^https?:\/\//i.test(src)) return src;
  return `${appUrl()}${src.startsWith("/") ? src : `/${src}`}`;
}

export function jsonLdScript(data: object) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function productJsonLd(product: PriceSource & StockSource & {
  id: string;
  title: string;
  description: string;
  images: string[];
  currency: string;
  location: string;
  brand: string;
  displayName: string;
  category?: string;
}, canonical: string) {
  const cents = startingPriceCents(product);
  const offer = cents == null ? undefined : {
    "@type": "Offer",
    priceCurrency: priceCurrency(product.currency),
    price: priceAmount(cents),
    availability: offerAvailability(product),
    url: canonical,
    areaServed: product.cta === "file" || !product.location.trim() ? undefined : product.location,
  };
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    description: descriptionPlain(product.description),
    sku: product.id,
    category: product.category || undefined,
    image: product.images.map(absoluteAsset),
    url: canonical,
    brand: product.brand || product.displayName,
    offers: offer,
  };
}

export function serviceJsonLd(product: {
  title: string;
  description: string;
  images: string[];
  location: string;
  currency: string;
  priceCents: number | null;
  quotePriceMode: string;
  quotePriceMaxCents: number | null;
  quotePriceUnit: string;
  quotePriceUnitCustom: string;
  username: string;
  providerName: string;
}, canonical: string) {
  const price = quotePriceFromProduct(product);
  const priced = quotePriceReady(price) && price.mode !== "custom" && price.amountCents != null;
  const specification = priced ? {
    "@type": "PriceSpecification",
    priceCurrency: priceCurrency(price.currency || product.currency),
    price: priceAmount(price.amountCents as number),
    minPrice: price.mode === "starting" || price.mode === "range" ? priceAmount(price.amountCents as number) : undefined,
    maxPrice: price.mode === "range" && price.maxCents != null ? priceAmount(price.maxCents) : undefined,
  } : undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: product.title,
    description: descriptionPlain(product.description),
    url: canonical,
    image: product.images.map(absoluteAsset),
    provider: {
      "@type": "LocalBusiness",
      name: product.providerName,
      url: `${appUrl()}/${product.username}`,
    },
    areaServed: product.location.trim() || undefined,
    offers: specification ? { "@type": "Offer", url: canonical, priceSpecification: specification } : undefined,
  };
}

export function sellerJsonLd(seller: { name: string; username: string; area: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: seller.name,
    url: `${appUrl()}/${seller.username}`,
    areaServed: seller.area.trim() || undefined,
  };
}
