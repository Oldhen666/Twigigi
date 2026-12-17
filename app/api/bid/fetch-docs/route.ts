import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { getCurrentUser } from "@/lib/auth";
import { canadaBuysDetail, decodeEntities } from "@/lib/bid-detail";
import { bidDocDir, listBidDocs, safeName, saveBidDoc } from "@/lib/bid-docs";

// Auto-download publicly accessible original tender documents.
// CanadaBuys CSV carries public attachment URLs; APC documents sit behind a
// supplier account and CANNOT be fetched server-side — reported honestly.
function extFrom(buf: Buffer, contentType: string): string {
  if (buf.subarray(0, 4).toString() === "%PDF") return ".pdf";
  if (buf[0] === 0x50 && buf[1] === 0x4b) return ".zip"; // docx/xlsx are zip containers
  if (/pdf/i.test(contentType)) return ".pdf";
  if (/word|msword/i.test(contentType)) return ".docx";
  if (/sheet|excel/i.test(contentType)) return ".xlsx";
  return "";
}
function nameFrom(url: string, disposition: string, buf: Buffer, contentType: string, idx: number): string {
  const m = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  if (m) { try { return safeName(decodeURIComponent(m[1])); } catch { return safeName(m[1]); } }
  const base = decodeEntities(url.split("?")[0].split("/").pop() ?? "");
  if (/\.[A-Za-z0-9]{2,5}$/.test(base)) return safeName(base);
  return safeName(`attachment-${idx + 1}${extFrom(buf, contentType) || ".bin"}`);
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const { source, id } = (await request.json().catch(() => ({}))) as { source?: string; id?: string };
  if (!source || !id) return NextResponse.json({ error: "缺少 source/id" }, { status: 400 });

  if (source === "APC") {
    return NextResponse.json({
      ok: false, source, id, files: await listBidDocs(source, id),
      inaccessible: "APC 标书文件在供应商账号后（Alberta OIDC 登录），服务器无法自动下载。请登录 APC 下载后在详情页附上，或由管理员用账号下载 attach。",
    });
  }
  const detail = await canadaBuysDetail(id);
  if (!detail) return NextResponse.json({ error: "not found" }, { status: 404 });
  const urls = detail.attachmentUrls;
  if (!urls.length) {
    return NextResponse.json({
      ok: false, source, id, files: await listBidDocs(source, id),
      inaccessible: "CanadaBuys 公告未提供公开附件链接；标书文件通常在 SAP Ariba 账号后，需登录下载后附上。",
    });
  }
  const dir = bidDocDir(source, id);
  await fs.mkdir(dir, { recursive: true });
  const downloaded: string[] = [], skipped: string[] = [], failed: { url: string; reason: string }[] = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    try {
      const res = await fetch(url, { cache: "no-store", redirect: "follow",
        headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" } });
      if (!res.ok) { failed.push({ url, reason: `HTTP ${res.status}` }); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length) { failed.push({ url, reason: "空文件" }); continue; }
      if (buf.length > 50 * 1024 * 1024) { failed.push({ url, reason: "超过 50MB" }); continue; }
      if (/text\/html/i.test(res.headers.get("content-type") ?? "") && buf.subarray(0, 4).toString() !== "%PDF") {
        failed.push({ url, reason: "返回的是网页而非文件（可能需要登录）" }); continue;
      }
      const name = nameFrom(url, res.headers.get("content-disposition") ?? "", buf, res.headers.get("content-type") ?? "", i);
      try {
        const st = await fs.stat(path.join(dir, name));
        if (st.size === buf.length) { skipped.push(name); continue; } // dedupe same name+size
      } catch {}
      await saveBidDoc(source, id, name, buf);
      downloaded.push(name);
    } catch (e) { failed.push({ url, reason: e instanceof Error ? e.message : String(e) }); }
  }
  return NextResponse.json({ ok: true, source, id, downloaded, skipped, failed, files: await listBidDocs(source, id) });
}
