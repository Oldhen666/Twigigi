import { getSellerWithProducts, listPublishedMatching, resolveSellerRoute } from "@/lib/db";
import { appUrl, isTwigLive } from "@/lib/format";
import type { PublicProduct, PublicSeller } from "@/lib/types";

export function sellerFeedProducts(segment: string, format: "csv" | "xml"): {
  redirect?: string;
  products?: PublicProduct[];
  seller?: PublicSeller;
} {
  const route = resolveSellerRoute(segment);
  if (!route) return {};
  if (route.redirect) return { redirect: `${appUrl()}/${route.publicId}/feed.${format}` };
  const seller = getSellerWithProducts(route.publicId);
  if (!seller) return {};
  const live = new Set(
    listPublishedMatching({})
      .filter((product) => product.publicId === seller.publicId && isTwigLive(product))
      .map((product) => product.id),
  );
  return { seller, products: seller.products.filter((product) => live.has(product.id)) };
}
