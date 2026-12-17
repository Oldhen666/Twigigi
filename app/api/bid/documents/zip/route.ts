import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { getCurrentUser } from "@/lib/auth";
import { bidDocDir, listBidDocs, safeName } from "@/lib/bid-docs";
import { zipStore } from "@/lib/bid-zip";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const id = url.searchParams.get("id") ?? "";
  const docs = await listBidDocs(source, id);
  if (!docs.length) return NextResponse.json({ error: "暂无已附文件" }, { status: 404 });
  const dir = bidDocDir(source, id);
  const files = [];
  for (const d of docs) files.push({ name: d.name, data: await fs.readFile(path.join(dir, d.name)) });
  const zip = zipStore(files);
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${safeName(source + "-" + id)}-documents.zip"`,
    },
  });
}
