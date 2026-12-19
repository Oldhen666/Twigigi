// Twigigi Bid: tender screening for the pilot client profile
// (small steel-structure fabrication + imported semi-finished + local assembly/delivery).
// Accuracy rules:
//  - "follow" requires a profile keyword in the TITLE (description-only hits cap at "watch")
//  - veto filter runs before scoring verdicts; every verdict shows its reasons
//  - matched terms are surfaced so a human can audit every push in seconds
// Sources: CanadaBuys official open data + Alberta Purchasing Connection (APC,
// which also carries AHS / municipal / school-board notices). Tender files sit
// behind SAP Ariba / APC supplier accounts and are uploaded by the client.

export type BidOpportunity = {
  title: string;
  solicitation: string;
  buyer: string;
  category: string;
  closing: string;
  daysLeft: number;
  score: number;
  lines: string[];
  matched: string[];
  veto: string[];
  verdict: "follow" | "watch" | "skip";
  source: string;
  url: string;
  ref: string;
  type: string;
  posted: string;
};

const PROFILE: Record<string, string[]> = {
  "太空舱/模块化": ["modular building", "modular home", "prefabricated building", "portable building", "modular office", "work camp", "housing unit", "modular classroom"],
  "帐篷/庇护": ["tent", "shelter", "canopy", "temporary shelter", "event tent"],
  "钢结构/储物": ["steel building", "metal building", "storage building", "storage shed", "garage", "shed", "fencing", "corral", "guardrail", "carport"],
};

const VETO: [string, RegExp][] = [
  ["指定品牌/零件号", /\b(part number|p\/n|ncage|brand name|oem parts?)\b/i],
  ["异地全施工", /\b(excavation|concrete foundation|site work|demolition|earthworks)\b/i],
  ["纯服务", /\b(accommodations?|hotel|catering|food services|janitorial|cleaning services|moving services)\b/i],
  ["维修保养类", /\b(repair|maintenance|renovation|refurbishment|inspection services)\b/i],
];

function esc(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function screen(input: {
  title: string;
  description: string;
  solicitation: string;
  buyer: string;
  category: string;
  closing: string;
  source: string;
  url: string;
  ref?: string;
  type?: string;
  posted?: string;
}): BidOpportunity | null {
  const closeDate = new Date(input.closing.slice(0, 10) + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (isNaN(closeDate.getTime()) || closeDate < today) return null;
  const title = input.title.toLowerCase();
  const text = (input.title + " " + input.description).toLowerCase();
  let score = 0;
  let titleHit = false;
  const lines = new Set<string>();
  const matched: string[] = [];
  for (const [line, kws] of Object.entries(PROFILE)) {
    for (const k of kws) {
      const pat = new RegExp("\\b" + esc(k) + "\\b");
      if (pat.test(title)) { score += 3; titleHit = true; lines.add(line); matched.push(k); }
      else if (pat.test(text)) { score += 1; lines.add(line); matched.push(k + "(描述)"); }
    }
  }
  const daysLeft = Math.round((closeDate.getTime() - today.getTime()) / 86400000);
  const veto = VETO.filter(([, pat]) => pat.test(text)).map(([name]) => name);
  if (daysLeft < 7) veto.push(`截止太近(${daysLeft}天)`);
  return {
    title: input.title,
    solicitation: input.solicitation,
    buyer: input.buyer,
    category: input.category,
    closing: input.closing.slice(0, 10),
    daysLeft,
    score,
    lines: [...lines],
    matched,
    veto,
    verdict: veto.length ? "skip" : titleHit && score >= 3 ? "follow" : "watch",
    source: input.source,
    url: input.url,
    ref: input.ref || input.solicitation,
    type: normalizeType(input.type || "", input.title),
    posted: (input.posted || "").slice(0, 10),
  };
}

export function normalizeType(raw: string, title: string): string {
  const t = (raw + " " + title).toLowerCase();
  if (/request for information|\brfi\b/.test(t)) return "RFI";
  if (/request for quotation|request for quote|\brfq\b/.test(t)) return "RFQ";
  if (/request for proposal|\brfp\b/.test(t)) return "RFP";
  if (/invitation to tender|\bitt\b|tender/.test(t)) return "ITT";
  if (/standing offer|supply arrangement/.test(t)) return "SO/SA";
  return raw ? raw.slice(0, 24) : "Other";
}

const rank = { follow: 0, watch: 1, skip: 2 } as const;
export function lastMonth(items: BidOpportunity[]) {
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 30);
  const c = cutoff.toISOString().slice(0, 10);
  return items.filter((i) => !i.posted || i.posted >= c);
}

export function sortOpportunities(items: BidOpportunity[]) {
  return items.sort((a, b) => rank[a.verdict] - rank[b.verdict] || b.score - a.score || a.closing.localeCompare(b.closing));
}

// ---------- CanadaBuys ----------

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

let cbCache: { at: number; data: BidOpportunity[] } | null = null;

export async function fetchCanadaBuys(force = false): Promise<BidOpportunity[]> {
  if (!force && cbCache && Date.now() - cbCache.at < 3600_000) return cbCache.data;
  // CSV is ~6.6MB, over Next's 2MB data-cache limit: bypass it, cache in memory.
  const res = await fetch(
    "https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv",
    { cache: "no-store", headers: { "user-agent": "TwigigiBid/0.2 (tender screening test)" } },
  );
  if (!res.ok) return cbCache?.data ?? [];
  const rows = parseCsv(await res.text());
  const out: BidOpportunity[] = [];
  for (const r of rows) {
    const item = screen({
      title: r["title-titre-eng"] || "",
      description: r["tenderDescription-descriptionAppelOffres-eng"] || "",
      solicitation: r["solicitationNumber-numeroSollicitation"] || "",
      buyer: r["contractingEntityName-nomEntitContractante-eng"] || "",
      category: r["procurementCategory-categorieApprovisionnement"] || "",
      closing: r["tenderClosingDate-appelOffresDateCloture"] || "",
      source: "CanadaBuys",
      url: r["noticeURL-URLavis-eng"] || `https://canadabuys.canada.ca/en/tender-opportunities?search=${encodeURIComponent(r["solicitationNumber-numeroSollicitation"]||"")}`,
      type: r["noticeType-avisType-eng"] || "",
      posted: r["publicationDate-datePublication"] || "",
    });
    if (item) out.push(item);
  }
  const data = sortOpportunities(lastMonth(out));
  cbCache = { at: Date.now(), data };
  return data;
}

// ---------- APC (Alberta Purchasing Connection, incl. AHS) ----------

let apcCache: { at: number; data: BidOpportunity[]; status: string } | null = null;

const APC_QUERIES = ["modular building", "tent", "steel building", "shed", "fencing"];

type ApcRecord = Record<string, unknown>;
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export async function fetchAPC(force = false): Promise<{ items: BidOpportunity[]; status: string }> {
  if (!force && apcCache && Date.now() - apcCache.at < 3600_000) return { items: apcCache.data, status: apcCache.status };
  // APC search API returns 500 unauthenticated after 2026-12-14 redesign;
  // public detail endpoint still works. Scan recent posting numbers.
  const year = new Date().getFullYear();
  const latest = 8234 + Math.max(0, Math.floor((Date.now() - Date.UTC(2026, 11, 17)) / 86400000)) * 40;
  const seen = new Map<string, BidOpportunity>();
  let ok = 0;
  for (let start = latest; start > latest - 400; start -= 20) {
    const batch = Array.from({ length: 20 }, (_, i) => start - i);
    const results = await Promise.all(batch.map(async (n) => {
      const ref = `AB-${year}-${String(n).padStart(5, "0")}`;
      try {
        const res = await fetch(`https://purchasing.alberta.ca/api/opportunity/public/${year}/${String(n).padStart(5, "0")}`, {
          cache: "no-store", headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36" } });
        if (!res.ok) return null;
        const json = (await res.json()) as { opportunity?: ApcRecord };
        return json.opportunity ? { ref, o: json.opportunity } : null;
      } catch { return null; }
    }));
    for (const r of results) {
      if (!r) continue;
      ok++;
      const v = r.o;
      const item = screen({
        title: str(v.shortTitle) || str(v.title),
        description: str(v.projectDescription),
        solicitation: str(v.solicitationNumber) || r.ref,
        buyer: str(v.title).split(" - ")[0] || str(v.organizationName),
        category: str(v.categoryCode),
        closing: str(v.closeDateTime),
        source: "APC",
        type: str(v.solicitationTypeCode) || str(v.opportunityTypeCode),
        posted: str(v.postDateTime),
        url: `https://purchasing.alberta.ca/posting/${r.ref}`,
        ref: r.ref,
      });
      if (item && !seen.has(r.ref)) seen.set(r.ref, item);
    }
  }
  const data = sortOpportunities(lastMonth([...seen.values()]));
  const status = ok > 0 ? `APC 已接入（扫描最近编号，命中 ${ok} 条，含 AHS/市政/学校公告）` : "APC 暂时拉不到，以下仅 CanadaBuys";
  if (ok > 0) apcCache = { at: Date.now(), data, status };
  return { items: data, status };
}
