import { apcDetail, canadaBuysDetail, decodeEntities, type BidDetail } from "@/lib/bid-detail";
import { listBidDocs, type StoredDoc } from "@/lib/bid-docs";
import { translateLongZh, translateZh } from "@/lib/bid-translate";

// Structured tender analysis built ONLY from the notice record + verbatim
// teardown quotes (with source file + page). Missing data is stated as
// "not disclosed" — never invented.
export type AnalysisSection = { title: string; lines: string[] };
export type BidAnalysis = {
  title: string; solicitation: string; buyer: string; source: string; url: string;
  closing: string; published: string; generatedAt: string; lang: "zh" | "en";
  sections: AnalysisSection[];
  documents: { name: string; sizeKb: number }[];
  inaccessible?: string;
};

const ND_EN = "Not disclosed in the notice/documents available.";
const CAT_MAP: Record<string, string[]> = {
  mandatory: ["截止与时间", "提交方式", "格式与份数", "其他强制表述"],
  qualifications: ["资质与证明", "保险与保证金"],
  evaluation: ["评分标准"],
};
function quotes(docs: StoredDoc[], cats: string[]): string[] {
  const out: string[] = [];
  for (const d of docs) {
    if (!d.teardown) continue;
    for (const i of d.teardown.items) {
      if (cats.includes(i.category)) out.push(`[${d.name} p.${i.page}] ${decodeEntities(i.quote)}`);
    }
  }
  return out;
}
function extra(detail: BidDetail, keys: string[]): string[] {
  return detail.extra.filter(([k]) => keys.some((x) => k.includes(x))).map(([k, v]) => `${k}: ${decodeEntities(v)}`);
}

export async function buildAnalysis(source: string, id: string, lang: "zh" | "en"): Promise<BidAnalysis | null> {
  const detail = source === "APC" ? await apcDetail(id) : await canadaBuysDetail(id);
  if (!detail) return null;
  const docs = await listBidDocs(source, id);
  const scope = decodeEntities(detail.scope || detail.description || "");
  const mandatory = quotes(docs, CAT_MAP.mandatory);
  const quals = quotes(docs, CAT_MAP.qualifications);
  const evalQ = quotes(docs, CAT_MAP.evaluation);
  const evalExtra = extra(detail, ["评选"]);
  const commercial = extra(detail, ["保证金", "贸易", "采购方式"]);
  const submitExtra = extra(detail, ["提交"]);
  const qtyLines = scope.split(/\n|(?<=[.;])\s+/).filter((l) =>
    /\b(quantit|units?|each|specification|dimensions?|capacity|model)\b/i.test(l) && /\d/.test(l)).slice(0, 20)
    .map((l) => decodeEntities(l.trim())).filter(Boolean);
  const risk: string[] = [];
  if (!docs.length) risk.push("No tender documents attached yet — mandatory requirements in the full documents have not been verified.");
  if (source === "APC") risk.push("APC documents sit behind a supplier account; download and attach them before relying on this analysis.");
  if (source !== "APC" && !detail.attachmentUrls.length) risk.push("CanadaBuys notice has no public attachment link; full documents are typically behind a SAP Ariba account.");
  if (detail.closing) {
    const days = Math.round((new Date(detail.closing.slice(0, 10)).getTime() - Date.now()) / 86400000);
    if (days < 14) risk.push(`Closing in ${days} day(s) — limited preparation time.`);
  }
  const sections: AnalysisSection[] = [
    { title: "Project overview", lines: [
      `Title: ${decodeEntities(detail.title)}`, `Solicitation: ${detail.solicitation}`,
      `Buyer: ${decodeEntities(detail.buyer) || ND_EN}`, `Category: ${decodeEntities(detail.category) || ND_EN}`,
      `Region: ${decodeEntities(detail.region) || ND_EN}`, `Source: ${detail.source} — ${detail.url}`] },
    { title: "Procurement scope and scope of work", lines: scope ? [scope] : [ND_EN] },
    { title: "Quantities and technical specifications", lines: qtyLines.length ? qtyLines : [ND_EN] },
    { title: "Mandatory requirements", lines: mandatory.length ? mandatory : [docs.length ? ND_EN : "Tender documents not yet attached — mandatory items cannot be verified."] },
    { title: "Supplier qualifications and certifications", lines: quals.length ? quals : [ND_EN] },
    { title: "Delivery and project schedule", lines: [
      detail.contractPeriod ? `Contract period: ${detail.contractPeriod}` : ND_EN,
      detail.region ? `Delivery region: ${decodeEntities(detail.region)}` : ND_EN] },
    { title: "Submission requirements and required documents", lines: [
      ...submitExtra, ...quotes(docs, ["提交方式", "格式与份数"])].length
      ? [...submitExtra, ...quotes(docs, ["提交方式", "格式与份数"])] : [ND_EN] },
    { title: "Evaluation and selection criteria", lines: [...evalExtra, ...evalQ].length ? [...evalExtra, ...evalQ] : [ND_EN] },
    { title: "Commercial and contractual conditions", lines: commercial.length ? commercial : [ND_EN] },
    { title: "Critical dates and deadlines", lines: [
      detail.published ? `Published: ${detail.published}` : ND_EN,
      detail.closing ? `Closing: ${detail.closing}` : ND_EN,
      ...extra(detail, ["提问截止", "补遗"])] },
    { title: "Key risks and potential concerns", lines: risk.length ? risk : ["No specific risks identified from the notice record; verify against full documents."] },
  ];
  const base: BidAnalysis = {
    title: decodeEntities(detail.title), solicitation: detail.solicitation,
    buyer: decodeEntities(detail.buyer), source: detail.source, url: detail.url,
    closing: detail.closing, published: detail.published,
    generatedAt: new Date().toISOString().slice(0, 10), lang, sections,
    documents: docs.map((d) => ({ name: d.name, sizeKb: Math.round(d.size / 1024) })),
    inaccessible: source === "APC"
      ? "APC documents require a supplier account login and cannot be auto-downloaded."
      : detail.attachmentUrls.length ? undefined
      : "No public attachment link on CanadaBuys; documents are typically behind a SAP Ariba account.",
  };
  if (lang === "en") return base;
  // Chinese: translate titles + lines (verbatim quotes keep source ref prefix)
  const flat: string[] = [base.title, ...(base.inaccessible ? [base.inaccessible] : []),
    ...sections.map((s) => s.title)];
  const lineIdx: [number, number, number][] = []; // section, line, flat index (short) ; -1 = long
  sections.forEach((s, si) => s.lines.forEach((line, li) => {
    if (line.length > 600) lineIdx.push([si, li, -1]);
    else { lineIdx.push([si, li, flat.length]); flat.push(line); }
  }));
  const translated = await translateZh(flat);
  base.title = translated[0] || base.title;
  let off = 1;
  if (base.inaccessible) { base.inaccessible = translated[off] || base.inaccessible; off++; }
  sections.forEach((s, i) => (s.title = translated[off + i] || s.title));
  for (const [si, li, fi] of lineIdx) {
    sections[si].lines[li] = fi >= 0 ? (translated[fi] || sections[si].lines[li])
      : await translateLongZh(sections[si].lines[li]);
  }
  return base;
}
