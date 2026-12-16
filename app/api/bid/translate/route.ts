import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

const cache = new Map<string, string>();
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const { texts } = (await request.json()) as { texts: string[] };
  const out: string[] = [];
  for (const text of (texts ?? []).slice(0, 60)) {
    if (cache.has(text)) { out.push(cache.get(text)!); continue; }
    try {
      const chunks: string[] = [];
      for (let i = 0; i < text.length; i += 700) chunks.push(text.slice(i, i + 700));
      let zh = "";
      for (const chunk of chunks.slice(0, 12)) {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(chunk)}`;
        const res = await fetch(url, { cache: "no-store" });
        const json = (await res.json()) as unknown[][];
        zh += (json[0] as [string][]).map((p) => p[0]).join("");
      }
      cache.set(text, zh || text);
      out.push(zh || text);
    } catch { out.push(text); }
  }
  return NextResponse.json({ texts: out });
}
