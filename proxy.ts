import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { normalizeSrc, SRC_COOKIE, RESERVED_USERNAMES } from "@/lib/format";
import { readSession, SESSION_COOKIE } from "@/lib/session";
import { resolveSellerRoute } from "@/lib/db";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const needsAuth = pathname === "/dashboard" || pathname.startsWith("/dashboard/") || pathname === "/admin" || pathname.startsWith("/admin/");
  if (needsAuth) {
    const session = await readSession(request.cookies.get(SESSION_COOKIE)?.value);
    if (!session?.userId) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "";
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
  }

  // Canonical seller URLs use the username. Legacy public_id links and old
  // usernames (aliases) 301 to /<username> with subpath and query preserved.
  if (request.method === "GET" || request.method === "HEAD") {
    const segment = pathname.split("/").filter(Boolean)[0] ?? "";
    if (segment && !RESERVED_USERNAMES.has(segment.toLowerCase())) {
      try {
        const route = resolveSellerRoute(decodeURIComponent(segment));
        if (route?.redirect) {
          const url = request.nextUrl.clone();
          url.pathname = `/${route.username}${pathname.slice(segment.length + 1)}`;
          return NextResponse.redirect(url, 301);
        }
      } catch {
        // Malformed segment: fall through to normal routing (404).
      }
    }
  }

  const response = NextResponse.next();
  const src = normalizeSrc(request.nextUrl.searchParams.get("src"));
  if (src) {
    response.cookies.set(SRC_COOKIE, src, {
      path: "/",
      maxAge: 60 * 60 * 24,
      sameSite: "lax",
      httpOnly: true,
    });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)$).*)"],
};
