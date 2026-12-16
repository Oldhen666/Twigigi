// Twigigi Bid experiment: tender screening for the pilot client profile
// (small steel-structure fabrication + imported semi-finished + local assembly/delivery).
// Sources: CanadaBuys official open data. APC ingestion is next; tender files
// themselves sit behind SAP Ariba / APC supplier accounts and are uploaded by the client.

export type BidOpportunity = {
  title: string;
  solicitation: string;
  category: string;
  closing: string;
  daysLeft: number;
  score: number;
  lines: string[];
  veto: string[];
  verdict: "follow" | "watch" | "skip";
  source: string;
  url: string;
};

const PROFILE: Record<string, string[]> = {
  "太空舱/模块化": ["modular building", "modular home", "prefabricated building", "portable building", "modular office", "work camp", "housing unit"],
  "帐篷/庇护": ["tent", "shelter", "canopy", "temporary shelter"],
  "钢结构/储物": ["steel building", "metal building", "storage building", "warehouse", "garage", "shed", "fencing", "guardrail"],
};

const VETO: [string, RegExp][] = [
  ["指定品牌/零件号", /\b(part number|p\/n|ncage|brand name|oem)\b/i],
  ["异地全施工", /\b(excavation|concrete foundation|site work|demolition)\b/i],
  ["纯服务", /\b(accommodations?|hotel|catering|food services|janitorial)\b/i],
];

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (ch !== "\r") field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const header = rows[0].map((h) => h.replace(/^﻿/, ""));
  return rows.slice(1).filter((r) => r.length > 1).map((r) => {
    const obj: Record<string, string> = {};
    header.forEach((h, i) => (obj[h] = r[i] ?? ""));
    return obj;
  });
}

let cache: { at: number; data: BidOpportunity[] } | null = null;

export async function fetchCanadaBuys(): Promise<BidOpportunity[]> {
  if (cache && Date.now() - cache.at < 3600_000) return cache.data;
  // CSV is ~6.6MB, over Next's 2MB data-cache limit: bypass it, cache in memory.
  const res = await fetch(
    "https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv",
    { cache: "no-store", headers: { "user-agent": "TwigigiBid/0.1 (tender screening test)" } },
  );
  if (!res.ok) return cache?.data ?? [];
  const rows = parseCsv(await res.text());
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const out: BidOpportunity[] = [];
  for (const r of rows) {
    const closing = (r["tenderClosingDate-appelOffresDateCloture"] || "").slice(0, 10);
    const closeDate = new Date(closing + "T00:00:00");
    if (isNaN(closeDate.getTime()) || closeDate < today) continue;
    const title = r["title-titre-eng"] || "";
    const desc = r["tenderDescription-descriptionAppelOffres-eng"] || "";
    const text = (title + " " + desc).toLowerCase();
    let score = 0;
    const lines = new Set<string>();
    for (const [line, kws] of Object.entries(PROFILE)) {
      for (const k of kws) {
        const pat = new RegExp("\\b" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b");
        if (pat.test(title.toLowerCase())) { score += 3; lines.add(line); }
        else if (pat.test(text)) { score += 1; lines.add(line); }
      }
    }
    if (score === 0) continue;
    const daysLeft = Math.round((closeDate.getTime() - today.getTime()) / 86400000);
    const veto = VETO.filter(([, pat]) => pat.test(text)).map(([name]) => name);
    if (daysLeft < 7) veto.push(`截止太近(${daysLeft}天)`);
    out.push({
      title,
      solicitation: r["solicitationNumber-numeroSollicitation"] || "",
      category: r["procurementCategory-categorieApprovisionnement"] || "",
      closing,
      daysLeft,
      score,
      lines: [...lines],
      veto,
      verdict: veto.length ? "skip" : score >= 3 ? "follow" : "watch",
      source: "CanadaBuys",
      url: r["noticeURL-URLavis-eng"] || "",
    });
  }
  const rank = { follow: 0, watch: 1, skip: 2 };
  const data = out.sort((a, b) => rank[a.verdict] - rank[b.verdict] || b.score - a.score || a.closing.localeCompare(b.closing));
  cache = { at: Date.now(), data };
  return data;
}
