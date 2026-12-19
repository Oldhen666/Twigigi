import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { source, id } = await req.json().catch(() => ({}));
  const token = process.env.BID_GITHUB_TOKEN;
  if (!token) return NextResponse.json({ error: "BID_GITHUB_TOKEN 未配置" }, { status: 503 });
  const r = await fetch("https://api.github.com/repos/Oldhen666/muse-bridge/actions/workflows/bid-download.yml/dispatches", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs: { source: String(source||""), tender_id: String(id||"") } }),
  });
  if (!r.ok) return NextResponse.json({ error: `GitHub 触发失败 ${r.status}` }, { status: 502 });
  return NextResponse.json({ ok: true, status: "queued" });
}
