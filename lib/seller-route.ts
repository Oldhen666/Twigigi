import { permanentRedirect } from "next/navigation";
import { resolveSellerRoute } from "@/lib/db";

// Canonical seller URLs use the username: /<username>/...
// Legacy public_id (u+12 hex) and old usernames (aliases) redirect here as a
// fallback; proxy.ts issues the 301 first and preserves the query string.
export function sellerPath(segment: string, rest = "") {
  const route = resolveSellerRoute(segment);
  if (!route) return null;
  if (route.redirect) permanentRedirect(`/${route.username}${rest}`);
  return route.username;
}
