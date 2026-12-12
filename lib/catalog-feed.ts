import { productUrl } from "@/lib/format";
import { descriptionPlain } from "@/lib/rich-text";
import { absoluteAsset, catalogPrice, feedAvailability, regularStartingPriceCents, startingPriceCents } from "@/lib/listing-meta";
import type { PublicProduct } from "@/lib/types";

export type FeedRow = {
  id: string;
  title: string;
  description: string;
  availability: "in stock" | "out of stock";
  condition: "new";
  price: string;
  sale_price: string;
  link: string;
  image_link: string;
  brand: string;
};

const COLUMNS = ["id", "title", "description", "availability", "condition", "price", "sale_price", "link", "image_link", "brand"] as const;

export function buyFeedRows(products: PublicProduct[]): FeedRow[] {
  const rows: FeedRow[] = [];
  for (const product of products) {
    if (product.cta !== "buy") continue;
    const cents = startingPriceCents(product);
    const regularCents = regularStartingPriceCents(product);
    const image = product.images[0];
    if (cents == null || !image) continue;
    rows.push({
      id: product.id,
      title: product.title.trim(),
      description: descriptionPlain(product.description).replace(/\s+/g, " ").trim(),
      availability: feedAvailability(product),
      condition: "new",
      price: catalogPrice(regularCents ?? cents, product.currency),
      sale_price: regularCents != null && cents < regularCents ? catalogPrice(cents, product.currency) : "",
      link: productUrl(product.username, product.slug),
      image_link: absoluteAsset(image),
      brand: product.displayName.trim() || product.brand.trim(),
    });
  }
  return rows;
}

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

export function feedCsv(rows: FeedRow[]) {
  const lines = [COLUMNS.join(",")];
  for (const row of rows) lines.push(COLUMNS.map((key) => csvCell(row[key])).join(","));
  return `${lines.join("\n")}\n`;
}

function xml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function feedXml(rows: FeedRow[], seller: { name: string; url: string }) {
  const items = rows.map((row) => `    <item>
      <g:id>${xml(row.id)}</g:id>
      <g:title>${xml(row.title)}</g:title>
      <g:description>${xml(row.description)}</g:description>
      <g:availability>${xml(row.availability)}</g:availability>
      <g:condition>${row.condition}</g:condition>
      <g:price>${xml(row.price)}</g:price>
      ${row.sale_price ? `<g:sale_price>${xml(row.sale_price)}</g:sale_price>` : ""}
      <g:link>${xml(row.link)}</g:link>
      <g:image_link>${xml(row.image_link)}</g:image_link>
      <g:brand>${xml(row.brand)}</g:brand>
    </item>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${xml(seller.name)}</title>
    <link>${xml(seller.url)}</link>
    <description>Buy Now listings</description>
${items}
  </channel>
</rss>
`;
}
