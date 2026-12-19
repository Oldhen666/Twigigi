// Opportunity detail: structured summary built ONLY from source fields.
// No generated prose about facts — every line traces to CanadaBuys CSV or the
// APC public record, so the summary cannot invent requirements or dates.

export function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;?/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]{3,}/g, "  ");
}
export type BidDetail = {
  title: string;
  source: string;
  solicitation: string;
  buyer: string;
  closing: string;
  published: string;
  category: string;
  region: string;
  contractPeriod: string;
  description: string;
  url: string;
  extra: [string, string][];
  documents: { name: string; type: string; sizeKb: number; addendum: boolean }[];
  attachmentUrls: string[];
  scope: string;
};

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

export async function canadaBuysDetail(solicitation: string): Promise<BidDetail | null> {
  const res = await fetch(
    "https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv",
    { cache: "no-store", headers: { "user-agent": "TwigigiBid/0.2 (tender screening test)" } },
  );
  if (!res.ok) return null;
  const rows = parseCsv(await res.text());
  const r = rows.find((x) => x["solicitationNumber-numeroSollicitation"] === solicitation);
  if (!r) return null;
  const g = (k: string) => (r[k] || "").trim();
  return {
    title: decodeEntities(g("title-titre-eng")),
    source: "CanadaBuys",
    solicitation,
    buyer: g("contractingEntityName-nomEntitContractante-eng"),
    closing: g("tenderClosingDate-appelOffresDateCloture"),
    published: g("publicationDate-datePublication"),
    category: [g("procurementCategory-categorieApprovisionnement"), g("noticeType-avisType-eng")].filter(Boolean).join(" · "),
    region: g("regionsOfOpportunity-regionAppelOffres-eng") || g("regionsOfDelivery-regionsLivraison-eng"),
    contractPeriod: [g("expectedContractStartDate-dateDebutContratPrevue"), g("expectedContractEndDate-dateFinContratPrevue")].filter(Boolean).join(" → "),
    description: decodeEntities(g("tenderDescription-descriptionAppelOffres-eng")),
    url: g("noticeURL-URLavis-eng") || `https://canadabuys.canada.ca/en/tender-opportunities?search=${encodeURIComponent(solicitation)}`,
    documents: [],
    attachmentUrls: (g("attachment-piecesJointes-eng") || "")
      .split(/[,\s]+/).map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u)),
    scope: decodeEntities(g("tenderDescription-descriptionAppelOffres-eng")),
    extra: [
      ["采购方式", g("procurementMethod-methodeApprovisionnement-eng")],
      ["评选标准", g("selectionCriteria-criteresSelection-eng")],
      ["GSIN", [g("gsin-nibs"), g("gsinDescription-nibsDescription-eng")].filter(Boolean).join(" ")],
      ["贸易协定", g("tradeAgreements-accordsCommerciaux-eng")],
      ["状态", g("tenderStatus-appelOffresStatut-eng")],
    ].filter(([, v]) => v) as [string, string][],
  };
}

export async function apcDetail(ref: string): Promise<BidDetail | null> {
  const m = ref.match(/AB-(\d{4})-(\d+)/i);
  if (!m) return null;
  const res = await fetch(`https://purchasing.alberta.ca/api/opportunity/public/${m[1]}/${m[2]}`, {
    cache: "no-store",
    headers: { "user-agent": "TwigigiBid/0.2 (tender screening test)" },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { opportunity?: Record<string, unknown> };
  const o = json.opportunity;
  if (!o) return null;
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
  const docs = (Array.isArray(o.documents) ? o.documents : []) as Record<string, unknown>[];
  return {
    title: s("shortTitle") || s("title"),
    source: "APC",
    solicitation: s("solicitationNumber") || ref,
    buyer: s("title").split(" - ")[0] || "",
    closing: s("closeDateTime"),
    published: s("postDateTime"),
    category: [s("categoryCode"), s("solicitationTypeCode")].filter(Boolean).join(" · "),
    region: s("regionOfDelivery"),
    contractPeriod: [s("deliveryStartDate").slice(0, 10), s("deliveryEndDate").slice(0, 10)].filter(Boolean).join(" → "),
    description: s("projectDescription"),
    url: s("externalOriginLink") || `https://purchasing.alberta.ca/posting/${ref}`,
    documents: docs.map((d) => ({
      name: typeof d.filename === "string" ? d.filename : "",
      type: typeof d.typeCode === "string" ? d.typeCode : "",
      sizeKb: typeof d.size === "number" ? Math.round(d.size / 1024) : 0,
      addendum: d.typeCode === "ADDENDUM",
    })).filter((d) => d.name),
    attachmentUrls: [],
    scope: decodeEntities([s("projectDescription"), s("additionalRequirements")].filter(Boolean).join("\n\n")),
    extra: [
      ["提问截止", s("questionSubmissionEndDate")],
      ["提交方式", s("submissionDetails") || s("otherSubmissionMethodValue")],
      ["投标保证金", s("bidSecurity")],
      ["文件数", docs.length ? `${docs.length} 个文件（登录 APC 账号下载）` : ""],
      ["补遗次数", typeof o.amendmentNumber === "number" && o.amendmentNumber > 0 ? String(o.amendmentNumber) : ""],
      ["状态", s("statusCode")],
    ].filter(([, v]) => v) as [string, string][],
  };
}
