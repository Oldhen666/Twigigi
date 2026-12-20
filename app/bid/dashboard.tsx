"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { BidOpportunity } from "@/lib/bid-screen";
import AttachedDocs from "./detail/attached-docs";
import AnalysisPanel from "./detail/analysis-panel";

const T = {
  zh: { inbox: "招标收件箱", all: "全部标", follow: "跟进", watch: "观察", skip: "跳过", teardown: "文件拆标", search: "搜索标题 / 买家 / 编号", type: "类型", source: "来源", sort: "排序", closing: "截止日期", newest: "最新发布", score: "匹配分", days: "天后截止", posted: "发布", buyer: "买家", orig: "原公告", empty: "没有符合筛选的标。", pick: "从中间列表选一个标查看详情", key: "关键信息", scope: "工作范围（中文译文）", docs: "标书文件", verdict: "筛标判断", matched: "命中", veto: "否决", none: "无", loading: "加载详情…", last30: "最近 30 天" },
  en: { inbox: "Bid Inbox", all: "All tenders", follow: "Follow", watch: "Watch", skip: "Skip", teardown: "Teardown", search: "Search title / buyer / number", type: "Type", source: "Source", sort: "Sort", closing: "Closing date", newest: "Newest", score: "Match score", days: "days left", posted: "Posted", buyer: "Buyer", orig: "Original", empty: "No tenders match.", pick: "Select a tender from the list", key: "Key facts", scope: "Scope (verbatim)", docs: "Tender documents", verdict: "Screening", matched: "Matched", veto: "Veto", none: "none", loading: "Loading…", last30: "Last 30 days" },
} as const;
type Lang = keyof typeof T;
const TYPE_ZH: Record<string,string> = { RFP:"RFP 提案", RFQ:"RFQ 报价", RFI:"RFI 信息征集", ITT:"ITT 投标邀请", "SO/SA":"SO/SA 长期供货", "Invitation to Qualify":"资格预审", Other:"其他" };

const I = ({ d }: { d: string }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d={d} /></svg>
);
const TYPE_CLS: Record<string, string> = {
  RFP: "bg-blue-700", RFQ: "bg-emerald-600", RFI: "bg-amber-500", ITT: "bg-violet-600",
  "SO/SA": "bg-cyan-600", "Invitation to Qualify": "bg-rose-600", Other: "bg-slate-500",
};
const ICON = {
  inbox: "M22 12h-6l-2 3h-4l-2-3H2 M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1z",
  follow: "M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1z",
  watch: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  skip: "M18.4 5.6a9 9 0 1 0 0 12.8M5.6 5.6l12.8 12.8",
  doc: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M9 13h6 M9 17h6",
  globe: "M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20z M2 12h20 M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20z",
  calendar: "M5 4h14a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M4 9h16 M8 2v4 M16 2v4",
  building: "M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16 M2 21h20 M9 7h2 M13 7h2 M9 11h2 M13 11h2 M9 15h2 M13 15h2",
  search: "M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14z M21 21l-4.3-4.3",
  target: "M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20z M12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10z M12 12h.01",
  layers: "M12 2 2 7l10 5 10-5z M2 12l10 5 10-5 M2 17l10 5 10-5",
};

type Detail = {
  detail: { title: string; solicitation: string; buyer: string; closing: string; published: string; category: string; region: string; contractPeriod: string; source: string; url: string; scope: string; extra: [string, string][]; documents: { name: string; sizeKb: number; addendum: boolean }[]; attachmentUrls?: string[] };
  verdict: { verdict: string; score: number; daysLeft: number; matched: string[]; veto: string[] } | null;
};

export default function Dashboard({ items, status }: { items: BidOpportunity[]; status: string }) {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("zh");
  const [q, setQ] = useState("");
  const [type, setType] = useState<string[]>([]);
  const [source, setSource] = useState<string[]>([]);
  const [verdict, setVerdict] = useState("all");
  const [sort, setSort] = useState("closing"); const [asc, setAsc] = useState(true);
  const [shown, setShown] = useState(50);
  const [sel, setSel] = useState<BidOpportunity | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(false);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [zh, setZh] = useState<Record<string, string>>({});
  useEffect(() => { try { setMarks(JSON.parse(localStorage.getItem("bid-marks") ?? "{}")); setZh(JSON.parse(localStorage.getItem("bid-zh") ?? "{}")); } catch {} }, []);
  const keyOf = (i: BidOpportunity) => i.source + ":" + i.ref;
  const verdictOf = (i: BidOpportunity) => marks[keyOf(i)] ?? i.verdict;
  function mark(i: BidOpportunity, v: string) {
    const next = { ...marks, [keyOf(i)]: v };
    setMarks(next); localStorage.setItem("bid-marks", JSON.stringify(next));
  }
  useEffect(() => { const s = localStorage.getItem("bid-lang"); if (s === "en" || s === "zh") setLang(s); }, []);
  const t = T[lang];
  const types = useMemo(() => [...new Set(items.map((i) => i.type))].sort(), [items]);
  const counts = useMemo(() => ({
    all: items.length,
    follow: items.filter((i) => verdictOf(i) === "follow").length,
    watch: items.filter((i) => verdictOf(i) === "watch").length,
    skip: items.filter((i) => verdictOf(i) === "skip").length,
  }), [items, marks]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = items.filter((i) =>
      (!type.length || type.includes(i.type)) && (!source.length || source.includes(i.source)) &&
      (verdict === "all" || verdictOf(i) === verdict) &&
      (!needle || (i.title + " " + i.buyer + " " + i.solicitation).toLowerCase().includes(needle)));
    if (sort === "closing") out.sort((a, b) => a.closing.localeCompare(b.closing));
    else if (sort === "newest") out.sort((a, b) => b.posted.localeCompare(a.posted));
    else out.sort((a, b) => b.score - a.score || a.closing.localeCompare(b.closing));
    if (!asc) out.reverse();
    return out;
  }, [items, q, type, source, verdict, sort, asc, marks]);
  useEffect(() => {
    if (lang !== "zh") return;
    const need = filtered.slice(0, shown).map((i) => i.title).filter((x) => !zh[x]);
    if (!need.length) return;
    fetch("/api/bid/translate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texts: need }) })
      .then((r) => r.json()).then((d) => {
        const next = { ...zh }; need.forEach((x, idx) => { if (d.texts?.[idx] && d.texts[idx] !== x) next[x] = d.texts[idx]; }); setZh(next);
        try { localStorage.setItem("bid-zh", JSON.stringify(next)); } catch {}
      }).catch(() => {});
  }, [lang, filtered, shown]);
  async function pick(i: BidOpportunity) {
    setSel(i); setDetail(null); setLoading(true); if (typeof window !== 'undefined' && window.innerWidth < 1024) history.pushState({ bidDetail: true }, '');
    try {
      const r = await fetch(`/api/bid/detail?source=${encodeURIComponent(i.source)}&id=${encodeURIComponent(i.ref)}&lang=${lang}`);
      if (r.ok) {
        const d = await r.json();
        setDetail(d);
        if (lang === "zh" && d.detail) {
          const fields = [d.detail.category, d.detail.region, ...(d.detail.extra ?? []).map((e: [string,string]) => e[1]),
            ...(d.verdict?.matched ?? []), ...(d.verdict?.veto ?? [])].filter((x: string) => x && /[A-Za-z]{3}/.test(x) && !zh[x]);
          const uniq = [...new Set(fields)];
          if (uniq.length) {
            const tr = await fetch("/api/bid/translate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texts: uniq }) });
            const td = await tr.json().catch(() => ({}));
            if (td.texts) setZh((prev) => { const n = { ...prev }; uniq.forEach((x, idx) => (n[x] = td.texts[idx] ?? x)); return n; });
          }
        }
      }
    } finally { setLoading(false); }
  }
  useEffect(() => { const onPop = () => setSel(null); window.addEventListener('popstate', onPop); return () => window.removeEventListener('popstate', onPop); }, []);
  useEffect(() => { if (sel) pick(sel); /* eslint-disable-next-line */ }, [lang]);
  const nav = (key: string, label: string, n: number, icon: string) => (
    <button key={key} onClick={() => setVerdict(key)}
      className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm ${verdict === key ? "bg-blue-700 font-semibold text-white" : "text-slate-600 hover:bg-slate-100"}`}>
      <I d={icon} /><span className="flex-1">{label}</span><span className="text-xs">{n}</span>
    </button>
  );
  const selCls = "rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm";
  const vlabel: Record<string, string> = { follow: t.follow, watch: t.watch, skip: t.skip };
  const rows: [string, string][] = detail ? ([
    [t.buyer, detail.detail.buyer], [t.closing, detail.detail.closing], [t.posted, detail.detail.published],
    [lang === "zh" ? "类别" : "Category", lang === "zh" ? (zh[detail.detail.category] ?? detail.detail.category) : detail.detail.category],
    [lang === "zh" ? "交付地区" : "Region", lang === "zh" ? (zh[detail.detail.region] ?? detail.detail.region) : detail.detail.region],
    [lang === "zh" ? "合同期" : "Contract period", detail.detail.contractPeriod],
    ...detail.detail.extra.map(([k, v]): [string,string] => [k, v.length > 120 ? `${v.split(/[,;]/).length} 项（见原公告）` : (lang === "zh" ? (zh[v] ?? v) : v)]),
  ].filter(([, v]) => v) as [string, string][]) : [];
  return (
    <div className="flex h-screen w-full font-sans">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-slate-200 bg-slate-50 p-3 md:flex">
        <p className="flex items-center gap-2 px-2 text-base font-bold text-slate-900"><span className="rounded bg-blue-700 p-1 text-white"><I d={ICON.target} /></span>Twigigi Bid</p>
        <p className="px-2 pb-3 text-xs text-slate-500">{t.last30} · APC + CanadaBuys</p>
        {nav("all", t.all, counts.all, ICON.inbox)}{nav("follow", t.follow, counts.follow, ICON.follow)}
        {nav("watch", t.watch, counts.watch, ICON.watch)}{nav("skip", t.skip, counts.skip, ICON.skip)}
        <div className="mt-auto space-y-1">
          <Link href="/bid/teardown" className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"><I d={ICON.doc} />{t.teardown}</Link>
          <button className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-100"
            onClick={() => { const n = lang === "zh" ? "en" : "zh"; setLang(n); localStorage.setItem("bid-lang", n); }}>
            <I d={ICON.globe} />{lang === "zh" ? "English" : "中文"}
          </button>
        </div>
      </aside>
      <section className="flex w-full max-w-md shrink-0 flex-col border-r border-slate-200 lg:w-[26rem]">
        <div className="border-b border-slate-200 p-3">
          <div className="flex items-center justify-between"><h1 className="text-lg font-bold">{t.inbox} <span className="text-sm font-normal text-slate-500">{filtered.length}</span></h1><button onClick={() => router.refresh()} className="rounded-md border border-slate-300 px-3 py-1 text-sm font-semibold">↻ {lang === "zh" ? "刷新" : "Refresh"}</button></div>
          <input value={q} onChange={(e) => { setQ(e.target.value); setShown(50); }} placeholder={t.search}
            className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <div className="flex flex-wrap items-center gap-1"><span className="text-xs text-slate-500">{t.type}:</span>{types.map((x) => <button key={x} onClick={() => setType(type.includes(x) ? type.filter((y) => y !== x) : [...type, x])} className={`rounded-full px-2 py-1 text-xs font-semibold ${type.includes(x) ? "bg-blue-700 text-white" : "border border-slate-300 text-slate-600"}`}>{lang === "zh" ? (TYPE_ZH[x] ?? x) : x}</button>)}</div>
            <div className="flex flex-wrap items-center gap-1"><span className="text-xs text-slate-500">{t.source}:</span>{["APC","CanadaBuys"].map((x) => <button key={x} onClick={() => setSource(source.includes(x) ? source.filter((y) => y !== x) : [...source, x])} className={`rounded-full px-2 py-1 text-xs font-semibold ${source.includes(x) ? "bg-blue-700 text-white" : "border border-slate-300 text-slate-600"}`}>{x}</button>)}</div>
            <select aria-label={t.sort} value={sort} onChange={(e) => setSort(e.target.value)} className={selCls}>
              <option value="closing">{t.sort}: {t.closing}</option>
              <option value="newest">{t.sort}: {t.newest}</option>
              <option value="score">{t.sort}: {t.score}</option>
            </select>
            <button onClick={() => setAsc(!asc)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold">{asc ? "↑ 升序" : "↓ 降序"}</button>
          </div>
          <p className="mt-2 text-xs text-slate-500">{status}</p>
        </div>
        <ul className="flex-1 divide-y divide-slate-200 overflow-y-auto">
          {filtered.slice(0, shown).map((i) => (
            <li key={i.source + i.ref + i.title}>
              <button onClick={() => pick(i)} className={`w-full px-4 py-3 text-left ${sel?.ref === i.ref && sel?.source === i.source ? "bg-blue-50" : "hover:bg-slate-50"}`}>
                <span className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded bg-slate-800 text-[10px] font-bold text-white">{i.source === "APC" ? "AB" : "CA"}</span>
                  <span className="text-sm font-bold text-slate-900">{i.buyer || i.source}</span>
                  <span className="ml-auto text-xs text-slate-500">{i.closing}</span>
                </span>
                <span className="mt-1.5 flex items-center gap-2 text-xs">
                  <span className={`rounded px-1.5 py-0.5 font-bold text-white ${TYPE_CLS[i.type] ?? "bg-slate-500"}`}>{lang === "zh" ? (TYPE_ZH[i.type] ?? i.type) : i.type}</span>
                  <span className="text-slate-500">{i.source} · {i.solicitation}</span>
                </span>
                <span className="mt-1 block text-sm font-semibold leading-snug">{lang === "zh" ? (zh[i.title] ?? "翻译中…") : i.title}</span>
                <span className="mt-0.5 block truncate text-xs text-slate-500">
                  {vlabel[verdictOf(i)]} · {i.daysLeft} {t.days}
                </span>
              </button>
            </li>
          ))}
          {filtered.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">{t.empty}</li>}
          {filtered.length > shown && (
            <li><button onClick={() => setShown(shown + 50)} className="w-full py-3 text-sm text-slate-500">
              {lang === "zh" ? `显示更多（${filtered.length - shown}）` : `Show more (${filtered.length - shown})`}
            </button></li>
          )}
        </ul>
      </section>
      <main className={`${sel ? "fixed inset-0 z-40 block bg-white" : "hidden"} min-w-0 flex-1 overflow-y-auto p-4 lg:static lg:block lg:p-6`}>
        {!sel && <p className="text-sm text-slate-500">{t.pick}</p>}
        {sel && (
          <>
            <button onClick={() => { setSel(null); }} className="mb-3 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold lg:hidden">← {lang === "zh" ? "返回列表" : "Back"}</button>
            <p className="text-xs font-semibold text-slate-500">{lang === "zh" ? (TYPE_ZH[sel.type] ?? sel.type) : sel.type} · {sel.source} · {sel.solicitation}</p>
            <h2 className="mt-1 text-2xl font-bold leading-snug">{lang === "zh" ? (zh[sel.title] ?? "翻译中…") : sel.title}</h2>
            <div className="mt-3 flex gap-2">
              {(["follow", "watch", "skip"] as const).map((v) => (
                <button key={v} onClick={() => mark(sel, v)}
                  className={`rounded-md px-3 py-1.5 text-sm font-semibold ${verdictOf(sel) === v ? "bg-blue-700 text-white" : "border border-slate-300 text-slate-600 hover:bg-slate-100"}`}>
                  {v === "follow" ? "★ " : ""}{vlabel[v]}
                </button>
              ))}
              {(detail?.detail.url || sel.url) && <a href={detail?.detail.url || sel.url} target="_blank" rel="noreferrer" className="rounded-md bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white">{t.orig} ↗</a>}
            </div>
            {loading && <p className="mt-4 text-sm text-slate-500">{t.loading}</p>}
            {detail && (
              <section className="mt-5 rounded-md border border-blue-200 bg-blue-50 p-4 text-sm">
                <p><b>{lang === "zh" ? "买家要什么：" : "Buyer wants: "}</b>{(lang === "zh" ? (zh[detail.detail.scope] ?? detail.detail.scope) : detail.detail.scope).split(/(?<=[。！？.!?])\s/)[0]?.slice(0, 200) || detail.detail.title}</p>
                <p className="mt-2"><b>{lang === "zh" ? "你要提供什么：" : "You provide: "}</b>{lang === "zh" ? (sel.type === "RFI" ? "反馈意见（对规格/供货能力的意见），不是报价、现在不签合同" : sel.type === "RFP" ? "方案 + 价格，拼综合评分" : sel.type === "RFQ" ? "按规格报价，合规最低价中标" : "见下方分析报告与标书文件") : (sel.type === "RFI" ? "Feedback on specs/capability — not a quote, no contract now" : sel.type === "RFP" ? "Proposal + price" : sel.type === "RFQ" ? "Quote to spec; lowest compliant wins" : "See analysis below")}</p>
                <p className="mt-2"><b>{lang === "zh" ? "截止：" : "Closes: "}</b>{detail.detail.closing} · {sel.daysLeft} {t.days} · <b>{lang === "zh" ? "适不适合你：" : "Fit: "}</b>{detail.verdict ? vlabel[detail.verdict.verdict] : ""}</p>
              </section>
            )}
            {detail?.verdict && (
              <section className="mt-5 rounded-md border border-slate-200 bg-white p-4 text-sm">
                <p className="font-semibold">{t.verdict}：{vlabel[detail.verdict.verdict]}（{detail.verdict.score} · {detail.verdict.daysLeft} {t.days}）</p>
                <p className="mt-1 text-slate-500">{t.matched}：{detail.verdict.matched.map((x) => lang === "zh" ? (zh[x] ?? x) : x).join("、") || t.none}
                  {detail.verdict.veto.length ? ` · ${t.veto}：${detail.verdict.veto.map((x) => lang === "zh" ? (zh[x] ?? x) : x).join("、")}` : ""}</p>
              </section>
            )}
            {detail && (
              <section className="mt-5 rounded-md border border-slate-200 bg-white p-4">
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900"><I d={ICON.layers} />{t.key}</h3>
                <dl className="mt-3 space-y-2 text-sm">
                  {rows.map(([k, v]) => (
                    <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-slate-500">{k}</dt><dd className="break-words">{v}</dd></div>
                  ))}
                </dl>
              </section>
            )}
            <AttachedDocs key={sel.source + sel.ref} source={sel.source} id={sel.ref} lang={lang} />
            <AnalysisPanel key={"a" + sel.source + sel.ref} source={sel.source} id={sel.ref} lang={lang} />
            {detail?.detail.scope && (
              <section className="mt-5 rounded-md border border-slate-200 bg-white p-4">
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900"><I d={ICON.doc} />{t.scope}</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{detail.detail.scope}</p>
              </section>
            )}
            {detail && (
              <section className="mt-5 rounded-md border border-slate-200 bg-white p-4">
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900"><I d={ICON.inbox} />{t.docs}（{detail.detail.documents.length}）</h3>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {detail.detail.documents.map((d) => (
                    <li key={d.name}>{d.addendum && <span className="mr-2 rounded bg-amber-600 px-2 py-0.5 text-xs font-semibold text-white">{lang === "zh" ? "补遗" : "Addendum"}</span>}
                      {d.name} <span className="text-xs text-slate-500">{d.sizeKb ? `${d.sizeKb} KB` : ""}</span></li>
                  ))}
                </ul>
                {detail.detail.url && <a href={detail.detail.url} target="_blank" rel="noreferrer"
                  className="mt-3 inline-block rounded-lg bg-blue-700 px-4 py-1.5 text-sm font-semibold text-white">{t.orig} ↗</a>}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
