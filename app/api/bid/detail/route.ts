import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { translateLongZh } from "@/lib/bid-translate";
import { apcDetail, canadaBuysDetail } from "@/lib/bid-detail";
import { screen } from "@/lib/bid-screen";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const id = url.searchParams.get("id") ?? "";
  const detail = source === "APC" ? await apcDetail(id) : await canadaBuysDetail(id);
  if (!detail) return NextResponse.json({ error: "not found" }, { status: 404 });
  const verdict = screen({
    title: detail.title, description: detail.description, solicitation: detail.solicitation,
    buyer: detail.buyer, category: detail.category, closing: detail.closing,
    source: detail.source, url: detail.url,
  });
  if (url.searchParams.get("lang") === "zh" && detail.scope) detail.scope = await translateLongZh(detail.scope);
  return NextResponse.json({ detail, verdict });
}
