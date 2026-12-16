// Twigigi Bid teardown: deterministic requirement extraction from a tender PDF.
// Accuracy design: NO generative rewriting. Every item is a verbatim quote from
// the document with its page number, so a human can verify each line against
// the source in seconds. Items are bucketed by rule, and anything the rules
// cannot classify is still surfaced under "其他强制表述" rather than dropped —
// a missed mandatory item disqualifies a bid, a noisy extra line only costs a glance.

export type TeardownItem = {
  category: string;
  quote: string;
  page: number;
  signal: string;
};

export type TeardownResult = {
  pages: number;
  items: TeardownItem[];
  counts: Record<string, number>;
};

const RULES: [string, RegExp][] = [
  ["截止与时间", /\b(closing date|submission deadline|deadline for|must be received by|no later than|question deadline|enquiries? (must|will) be (received|submitted))\b/i],
  ["提交方式", /\b(submit|submission|upload|deliver(ed)? to|sealed|electronic submission|bonfire|ariba|bids&tenders)\b.*\b(must|shall|required|only|through|via)\b/i],
  ["保险与保证金", /\b(insurance|bid bond|performance bond|labour and material|wcb|workers'? compensation|certificate of insurance|liability)\b/i],
  ["资质与证明", /\b(licen[cs]e|certificat(e|ion)|accredit|qualif(y|ied|ication)|reference(s)? (must|shall|required)|years? of experience)\b/i],
  ["评分标准", /\b(evaluation criteria|scored|points|weighting|rated criteria|price (will|shall) be evaluated)\b/i],
  ["格式与份数", /\b(format|page limit|font|copies|original and|signed by|signature|appendix|form(s)? (must|shall) be (completed|submitted))\b/i],
];

const MANDATORY = /\b(must|shall|mandatory|required|will be rejected|non-compliant|disqualif\w*|failure to)\b/i;

function sentences(pageText: string): string[] {
  return pageText
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9(])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 30 && s.length <= 600);
}

export function teardownPages(pageTexts: string[]): TeardownResult {
  const items: TeardownItem[] = [];
  const seen = new Set<string>();
  pageTexts.forEach((text, idx) => {
    for (const sentence of sentences(text)) {
      const mandatory = MANDATORY.test(sentence);
      let category = "";
      let signal = "";
      for (const [name, pat] of RULES) {
        const m = sentence.match(pat);
        if (m) { category = name; signal = m[0]; break; }
      }
      if (!category && mandatory) { category = "其他强制表述"; signal = sentence.match(MANDATORY)?.[0] ?? "must"; }
      if (!category) continue;
      // Deadline/submission/insurance lines matter even without "must".
      if (!mandatory && category === "其他强制表述") continue;
      const key = sentence.slice(0, 120).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ category, quote: sentence, page: idx + 1, signal });
    }
  });
  const order = ["截止与时间", "提交方式", "保险与保证金", "资质与证明", "评分标准", "格式与份数", "其他强制表述"];
  items.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.page - b.page);
  const counts: Record<string, number> = {};
  for (const i of items) counts[i.category] = (counts[i.category] ?? 0) + 1;
  return { pages: pageTexts.length, items, counts };
}
