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
      url: r["noticeURL-URLavis-eng"] || "",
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
  const seen = new Map<string, BidOpportunity>();
  let ok = 0;
  let lastError = "";
  for (const query of APC_QUERIES) {
    try {
      // APC 改版（2026.12.14）后 UI 是 Text-Phrases 列表模型，旧 {query,...}
      // 格式返回 400。按可能性依次试新格式；全失败时把 400 响应体带回
      // 状态行（admin-only 页面），验证错误通常会点名缺的字段。
      const base = { statuses: [{ value: "Open", selected: true }],
        postDateRange: "Past 30 days", closeDateRange: "- NONE -", deliveryRegion: "" };
      const payloads: Record<string, unknown>[] = [
        { filter: { ...base, textPhrases: [{ value: query, selected: true }] }, limit: 20, offset: 0 },
        { filter: { ...base, textPhrases: [{ phrase: query, selected: true }] }, limit: 20, offset: 0 },
        { filter: { ...base, textPhrases: [] }, limit: 20, offset: 0 },
        { filter: { ...base, textPhrases: [query], categories: [], contractingOrganizations: [], unspscCommodityCodes: [], postingTypes: [], solicitationTypes: [], regionsOfDelivery: [] }, limit: 20, offset: 0 },
        { filter: { ...base, textPhrases: [{ value: query, selected: true }], categories: [], contractingOrganizations: [], unspscCommodityCodes: [], postingTypes: [], solicitationTypes: [], regionsOfDelivery: [] }, limit: 20, offset: 0 },
      ];









      let res: Response | null = null;
      let errBody = "";
      for (const payload of payloads) {
        res = await fetch("https://purchasing.alberta.ca/api/opportunity/search", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
          body: JSON.stringify(payload),
        });
        if (res.ok) break;
        if (!errBody) errBody = (await res.text().catch(() => "")).slice(0, 1200);
      }
      if (!res) continue;
      if (!res.ok) { lastError = `HTTP ${res.status}${errBody ? ` ${errBody}` : ""}`; continue; }
      const json = (await res.json()) as { values?: ApcRecord[]; items?: ApcRecord[]; results?: ApcRecord[]; data?: ApcRecord[] };
      ok++;
      for (const v of json.values ?? json.items ?? json.results ?? json.data ?? []) {
        const ref = str(v.referenceNumber);
        const item = screen({
          title: str(v.shortTitle) || str(v.title),
          description: str(v.projectDescription),
          solicitation: str(v.solicitationNumber) || ref,
          buyer: str(v.organizationName) || str(v.contractingOrganizationName),
          category: str(v.categoryCode),
          closing: str(v.closeDateTime),
          source: "APC",
        type: str(v.solicitationType) || str(v.opportunityType) || str(v.type),
        posted: str(v.postDateTime) || str(v.postingDateTime),
          url: ref ? `https://purchasing.alberta.ca/posting/${ref}` : "https://purchasing.alberta.ca/",
          ref,
        });
        if (item && ref && !seen.has(ref)) seen.set(ref, item);
      }
    } catch (e) {
      lastError = e instanceof Error ? e.message : "fetch failed";
    }
  }
  const data = sortOpportunities(lastMonth([...seen.values()]));
  const status = ok > 0 ? `APC 已接入（${ok}/${APC_QUERIES.length} 个查询成功，含 AHS/市政/学校公告）` : `APC 暂时拉不到（${lastError || "未知错误"}），以下仅 CanadaBuys`;
  if (ok > 0) apcCache = { at: Date.now(), data, status };
  return { items: data, status };
}
