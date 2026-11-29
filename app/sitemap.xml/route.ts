import { connection } from "next/server";
import { sitemapEntries, sitemapXml } from "@/lib/sitemap";

export async function GET() {
  await connection();
  return new Response(sitemapXml(sitemapEntries()), {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
