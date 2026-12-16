import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { teardownPages } from "@/lib/bid-teardown";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    return NextResponse.json({ error: "admin only" }, { status: 403 });
  }
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "请上传 PDF 文件" }, { status: 400 });
  }
  if (file.size > 25 * 1024 * 1024) {
    return NextResponse.json({ error: "文件超过 25MB" }, { status: 400 });
  }
  try {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: new Uint8Array(await file.arrayBuffer()) });
    const result = await parser.getText();
    const pageTexts = result.pages.map((p) => p.text);
    if (!pageTexts.some((t) => t.trim().length > 50)) {
      return NextResponse.json(
        { error: "PDF 里抽不到文字（可能是扫描件），需要 OCR，下一步接本地 GPU 处理" },
        { status: 422 },
      );
    }
    return NextResponse.json({ name: file.name, ...teardownPages(pageTexts) });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "解析失败" },
      { status: 500 },
    );
  }
}
