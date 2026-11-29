import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/format";

export default function robots(): MetadataRoute.Robots {
  const origin = appUrl().replace(/\/$/, "");
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${origin}/sitemap.xml`,
  };
}
