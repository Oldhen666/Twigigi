import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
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
  if (url.searchParams.get("lang") === "zh" && detail.scope) {
    try {
      let zh = "";
      for (let i = 0; i < detail.scope.length && i < 8400; i += 700) {
        const chunk = detail.scope.slice(i, i + 700);
        const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(chunk)}`, { cache: "no-store" });
        const json = (await res.json()) as unknown[][];
        zh += (json[0] as [string][]).map((x) => x[0]).join("");
      }
      if (zh) detail.scope = zh;
    } catch {}
  }
  return NextResponse.json({ detail, verdict });
}
