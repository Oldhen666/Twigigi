import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildAnalysis } from "@/lib/bid-analysis";
import { analysisDocx, analysisPdf } from "@/lib/bid-export";
import { safeName } from "@/lib/bid-docs";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const id = url.searchParams.get("id") ?? "";
  const lang = url.searchParams.get("lang") === "en" ? "en" : "zh";
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "docx";
  const analysis = await buildAnalysis(source, id, lang);
  if (!analysis) return NextResponse.json({ error: "not found" }, { status: 404 });
  const name = `${safeName(source + "-" + id)}-analysis-${lang}.${format}`;
  const buf = format === "pdf" ? analysisPdf(analysis) : analysisDocx(analysis);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": format === "pdf" ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  });
}
