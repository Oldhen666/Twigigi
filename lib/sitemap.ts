import { listPublishedMatching } from "@/lib/db";
import { appUrl, isTwigLive } from "@/lib/format";

export type SitemapEntry = {
  loc: string;
  lastmod?: string;
};

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function sitemapEntries(origin = appUrl()): SitemapEntry[] {
  const base = origin.replace(/\/$/, "");
  const entries: SitemapEntry[] = [{ loc: `${base}/` }, { loc: `${base}/pricing` }];
  const seen = new Set(entries.map((entry) => entry.loc));
  const live = listPublishedMatching({})
    .filter((product) => isTwigLive(product))
    .sort((a, b) => a.publicId.localeCompare(b.publicId) || a.slug.localeCompare(b.slug));
  const sellers = new Map<string, string>();
  for (const product of live) {
    const id = product.publicId.trim();
    if (!id) continue;
    const parsed = Date.parse(product.updatedAt);
    const iso = Number.isFinite(parsed) ? new Date(parsed).toISOString() : "";
    const current = sellers.get(id);
    if (current == null || iso > current) sellers.set(id, iso);
  }
  for (const [id, lastmod] of sellers) {
    const loc = `${base}/${encodeURIComponent(id)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    entries.push({ loc, lastmod: lastmod || undefined });
  }
  for (const product of live) {
    const id = product.publicId.trim();
    const slug = product.slug.trim();
    if (!id || !slug) continue;
    const loc = `${base}/${encodeURIComponent(id)}/${encodeURIComponent(slug)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    const parsed = Date.parse(product.updatedAt);
    entries.push({ loc, lastmod: Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined });
  }
  return entries;
}

export function sitemapXml(entries: SitemapEntry[]) {
  const urls = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : "";
      return `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>${lastmod}\n  </url>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
