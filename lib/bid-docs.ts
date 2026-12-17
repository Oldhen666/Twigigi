import { promises as fs } from "fs";
import path from "path";
import { teardownPages, type TeardownResult } from "@/lib/bid-teardown";

export const BID_DOCS_ROOT = path.join(process.cwd(), "data", "bid-docs");
export const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
export const bidDocDir = (source: string, id: string) =>
  path.join(BID_DOCS_ROOT, `${safeName(source)}-${safeName(id)}`);

export type StoredDoc = { name: string; size: number; teardown: TeardownResult | null };

export async function listBidDocs(source: string, id: string): Promise<StoredDoc[]> {
  const dir = bidDocDir(source, id);
  try {
    const names = await fs.readdir(dir);
    const files: StoredDoc[] = [];
    for (const name of names.filter((n) => !n.endsWith(".teardown.json")).sort()) {
      const st = await fs.stat(path.join(dir, name));
      let teardown: TeardownResult | null = null;
      try { teardown = JSON.parse(await fs.readFile(path.join(dir, `${name}.teardown.json`), "utf8")); } catch {}
      files.push({ name, size: st.size, teardown });
    }
    return files;
  } catch { return []; }
}

export async function saveBidDoc(source: string, id: string, name: string, buf: Buffer) {
  const dir = bidDocDir(source, id);
  await fs.mkdir(dir, { recursive: true });
  const safe = safeName(name);
  await fs.writeFile(path.join(dir, safe), buf);
  let teardown: TeardownResult | { error: string } | null = null;
  if (buf.subarray(0, 4).toString() === "%PDF") {
    try {
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({ data: new Uint8Array(buf) });
      const result = await parser.getText();
      const pageTexts = result.pages.map((p) => p.text);
      if (pageTexts.some((t) => t.trim().length > 50)) {
        teardown = teardownPages(pageTexts);
        await fs.writeFile(path.join(dir, `${safe}.teardown.json`), JSON.stringify(teardown));
      } else teardown = { error: "扫描版 PDF，无可提取文本（需 OCR）" };
    } catch (e) { teardown = { error: e instanceof Error ? e.message : String(e) }; }
  }
  return { name: safe, size: buf.length, teardown };
}
