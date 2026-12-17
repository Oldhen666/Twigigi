import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { getCurrentUser } from "@/lib/auth";
import { teardownPages } from "@/lib/bid-teardown";

const ROOT = path.join(process.cwd(), "data", "bid-docs");
const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);

async function requireAdmin() {
  const user = await getCurrentUser();
  return user && user.role === "admin" ? user : null;
}

export async function GET(request: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "admin only" }, { status: 403 });
  const url = new URL(request.url);
  const source = safe(url.searchParams.get("source") ?? "");
  const id = safe(url.searchParams.get("id") ?? "");
  const file = url.searchParams.get("file");
  const dir = path.join(ROOT, `${source}-${id}`);
  if (file) {
    const fp = path.join(dir, safe(file));
    try {
      const buf = await fs.readFile(fp);
      return new Response(new Uint8Array(buf), {
        headers: {
          "Content-Type": file.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream",
          "Content-Disposition": `${url.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${safe(file)}"`,
        },
      });
    } catch {
      return NextResponse.json({ error: "文件不存在" }, { status: 404 });
    }
  }
  try {
    const names = await fs.readdir(dir);
    const files = [];
    for (const name of names.filter((n) => !n.endsWith(".teardown.json"))) {
      const st = await fs.stat(path.join(dir, name));
      let teardown = null;
      try {
        teardown = JSON.parse(await fs.readFile(path.join(dir, `${name}.teardown.json`), "utf8"));
      } catch {}
      files.push({ name, size: st.size, teardown });
    }
    return NextResponse.json({ files });
  } catch {
    return NextResponse.json({ files: [] });
  }
}

export async function POST(request: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "admin only" }, { status: 403 });
  const form = await request.formData();
  const source = safe(String(form.get("source") ?? ""));
  const id = safe(String(form.get("id") ?? ""));
  const file = form.get("file");
  if (!source || !id || !(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "缺少文件或标的标识" }, { status: 400 });
  }
  if (file.size > 50 * 1024 * 1024) return NextResponse.json({ error: "文件超过 50MB" }, { status: 400 });
  const dir = path.join(ROOT, `${source}-${id}`);
  await fs.mkdir(dir, { recursive: true });
  const name = safe(file.name);
  const buf = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(path.join(dir, name), buf);
  let teardown = null;
  if (buf.subarray(0, 4).toString() === "%PDF") {
    try {
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({ data: new Uint8Array(buf) });
      const result = await parser.getText();
      const pageTexts = result.pages.map((p) => p.text);
      if (pageTexts.some((t) => t.trim().length > 50)) {
        teardown = teardownPages(pageTexts);
        await fs.writeFile(path.join(dir, `${name}.teardown.json`), JSON.stringify(teardown));
      }
    } catch (e) {
      teardown = { error: e instanceof Error ? e.message : String(e) } as never;
    }
  }
  return NextResponse.json({ ok: true, name, size: file.size, teardown });
}
