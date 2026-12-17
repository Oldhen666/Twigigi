import { zipStore } from "@/lib/bid-zip";
import type { BidAnalysis } from "@/lib/bid-analysis";

const escXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function analysisDocx(a: BidAnalysis): Buffer {
  const zh = a.lang === "zh";
  const p = (text: string, style = "", size = 22, bold = false) =>
    `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:rPr>${bold ? "<w:b/>" : ""}<w:sz w:val="${size}"/><w:rFonts w:ascii="Calibri" w:eastAsia="Microsoft YaHei"/></w:rPr><w:t xml:space="preserve">${escXml(text)}</w:t></w:r></w:p>`;
  const body: string[] = [
    p(zh ? "招标分析报告" : "Tender Analysis Report", "Title", 36, true),
    p(a.title, "", 28, true),
    p(`${zh ? "编号" : "Reference"}: ${a.solicitation}`),
    p(`${zh ? "采购机构" : "Procurement organization"}: ${a.buyer}`),
    p(`${zh ? "来源" : "Source"}: ${a.source} — ${a.url}`),
    p(`${zh ? "发布" : "Published"}: ${a.published || "-"}    ${zh ? "截止" : "Closing"}: ${a.closing || "-"}`),
    p(`${zh ? "报告生成日期" : "Report generated"}: ${a.generatedAt}`),
  ];
  if (a.inaccessible) body.push(p(`${zh ? "文件可达性" : "Document accessibility"}: ${a.inaccessible}`));
  a.sections.forEach((s, i) => {
    body.push(p(`${i + 1}. ${s.title}`, "Heading1", 28, true));
    for (const line of s.lines) for (const part of line.split("\n")) if (part.trim()) body.push(p(part));
  });
  body.push(p(zh ? "关联标书文件" : "Associated tender documents", "Heading1", 28, true));
  if (a.documents.length) a.documents.forEach((d) => body.push(p(`- ${d.name} (${d.sizeKb} KB)`)));
  else body.push(p(zh ? "暂无已附文件。" : "No documents attached yet."));
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:bottom="1080" w:left="1080" w:right="1080"/></w:sectPr></w:body></w:document>`;
  const types = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return zipStore([
    { name: "[Content_Types].xml", data: Buffer.from(types) },
    { name: "_rels/.rels", data: Buffer.from(rels) },
    { name: "word/document.xml", data: Buffer.from(document) },
  ]);
}

// PDF with Adobe built-in CJK CID font (STSong-Light / UniGB-UCS2-H) so Chinese
// renders in standard readers without embedding a font file.
function hexUtf16(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) out += s.charCodeAt(i).toString(16).padStart(4, "0");
  return out.toUpperCase();
}
function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let cur = "", w = 0;
    for (const ch of para) {
      const cw = ch.charCodeAt(0) > 0x2e7f ? 2 : 1;
      if (w + cw > max) { lines.push(cur); cur = ""; w = 0; }
      cur += ch; w += cw;
    }
    lines.push(cur);
  }
  return lines;
}
export function analysisPdf(a: BidAnalysis): Buffer {
  const zh = a.lang === "zh";
  const rows: { text: string; size: number; gap: number }[] = [];
  const add = (text: string, size = 11, gap = 6) =>
    wrap(text, size >= 16 ? 42 : 88).forEach((l) => rows.push({ text: l, size, gap }));
  add(zh ? "招标分析报告" : "Tender Analysis Report", 20, 10);
  add(a.title, 15, 8);
  add(`${zh ? "编号" : "Reference"}: ${a.solicitation}`);
  add(`${zh ? "采购机构" : "Procurement organization"}: ${a.buyer}`);
  add(`${zh ? "来源" : "Source"}: ${a.source} — ${a.url}`);
  add(`${zh ? "发布" : "Published"}: ${a.published || "-"}   ${zh ? "截止" : "Closing"}: ${a.closing || "-"}`);
  add(`${zh ? "报告生成日期" : "Report generated"}: ${a.generatedAt}`, 11, 12);
  if (a.inaccessible) add(`${zh ? "文件可达性" : "Document accessibility"}: ${a.inaccessible}`, 11, 10);
  a.sections.forEach((s, i) => {
    add(`${i + 1}. ${s.title}`, 14, 8);
    s.lines.forEach((l) => add(l, 11, 5));
  });
  add(zh ? "关联标书文件" : "Associated tender documents", 14, 8);
  if (a.documents.length) a.documents.forEach((d) => add(`- ${d.name} (${d.sizeKb} KB)`, 11));
  else add(zh ? "暂无已附文件。" : "No documents attached yet.", 11);

  const pages: string[] = [];
  let y = 750, ops: string[] = [];
  for (const r of rows) {
    const lh = r.size + r.gap;
    if (y - lh < 60) { pages.push(ops.join("\n")); ops = []; y = 750; }
    y -= lh;
    if (r.text) ops.push(`BT /F1 ${r.size} Tf 56 ${y} Td <${hexUtf16(r.text)}> Tj ET`);
  }
  pages.push(ops.join("\n"));

  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objects[1] = `<< /Type /Catalog /Pages 2 0 R >>`;
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = `<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor << /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [0 -200 1000 900] /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >> /DW 1000 >>] >>`;
  pages.forEach((content, i) => {
    objects[pageIds[i]] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`;
    objects[pageIds[i] + 1] = `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`;
  });
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let i = 1; i < objects.length; i++) {
    offsets[i] = Buffer.byteLength(pdf);
    pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i++) pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}
