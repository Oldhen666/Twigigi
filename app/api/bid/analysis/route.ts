import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildAnalysis } from "@/lib/bid-analysis";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const id = url.searchParams.get("id") ?? "";
  const lang = url.searchParams.get("lang") === "en" ? "en" : "zh";
  const analysis = await buildAnalysis(source, id, lang);
  if (!analysis) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ analysis });
}
