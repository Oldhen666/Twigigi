import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { getCurrentUser } from "@/lib/auth";
import { fetchAPC, fetchCanadaBuys } from "@/lib/bid-screen";

// Daily collection refresh: force re-pull, diff against last snapshot
// (new / closing-changed / disappeared = cancelled or closed), persist snapshot.
// Auth: admin session OR x-cron-secret header matching BID_CRON_SECRET.
const SNAPSHOT = path.join(process.cwd(), "data", "bid-snapshot.json");
type Snap = { at: string; items: Record<string, { title: string; closing: string; posted: string }> };

async function handle(request: Request) {
  const secret = process.env.BID_CRON_SECRET || "";
  const cronOk = secret && request.headers.get("x-cron-secret") === secret;
  const user = cronOk ? null : await getCurrentUser();
  if (!cronOk && (!user || user.role !== "admin"))
    return NextResponse.json({ error: "admin or cron secret required" }, { status: 403 });
  const [cb, apc] = await Promise.all([
    fetchCanadaBuys(true).catch(() => []),
    fetchAPC(true).catch(() => ({ items: [], status: "APC 拉取失败" })),
  ]);
  const items = [...apc.items, ...cb];
  const current: Snap["items"] = {};
  for (const i of items) current[`${i.source}:${i.ref}`] = { title: i.title, closing: i.closing, posted: i.posted };
  let prev: Snap | null = null;
  try { prev = JSON.parse(await fs.readFile(SNAPSHOT, "utf8")); } catch {}
  const added: string[] = [], closingChanged: { ref: string; from: string; to: string }[] = [], removed: string[] = [];
  if (prev) {
    for (const [k, v] of Object.entries(current)) {
      if (!prev.items[k]) added.push(k);
      else if (prev.items[k].closing !== v.closing) closingChanged.push({ ref: k, from: prev.items[k].closing, to: v.closing });
    }
    for (const k of Object.keys(prev.items)) if (!current[k]) removed.push(k);
  }
  await fs.mkdir(path.dirname(SNAPSHOT), { recursive: true });
  await fs.writeFile(SNAPSHOT, JSON.stringify({ at: new Date().toISOString(), items: current } satisfies Snap));
  return NextResponse.json({
    ok: true, at: new Date().toISOString(), total: items.length,
    canadaBuys: cb.length, apc: apc.items.length, apcStatus: apc.status,
    firstSnapshot: !prev, newCount: added.length, new: added.slice(0, 100),
    closingChanged, removedCount: removed.length, removed: removed.slice(0, 100),
  });
}
export const GET = handle;
export const POST = handle;
