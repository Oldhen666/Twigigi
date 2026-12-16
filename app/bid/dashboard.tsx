"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { BidOpportunity } from "@/lib/bid-screen";
import AttachedDocs from "./detail/attached-docs";

const T = {
  zh: { inbox: "招标收件箱", all: "全部标", follow: "跟进", watch: "观察", skip: "跳过", teardown: "文件拆标", search: "搜索标题 / 买家 / 编号", type: "类型", source: "来源", sort: "排序", closing: "截止日期", newest: "最新发布", score: "匹配分", days: "天后截止", posted: "发布", buyer: "买家", orig: "原公告", empty: "没有符合筛选的标。", pick: "从中间列表选一个标查看详情", key: "关键信息", scope: "Scope（工作范围，原文）", docs: "标书文件", verdict: "筛标判断", matched: "命中", veto: "否决", none: "无", loading: "加载详情…", last30: "最近 30 天" },
  en: { inbox: "Bid Inbox", all: "All tenders", follow: "Follow", watch: "Watch", skip: "Skip", teardown: "Teardown", search: "Search title / buyer / number", type: "Type", source: "Source", sort: "Sort", closing: "Closing date", newest: "Newest", score: "Match score", days: "days left", posted: "Posted", buyer: "Buyer", orig: "Original", empty: "No tenders match.", pick: "Select a tender from the list", key: "Key facts", scope: "Scope (verbatim)", docs: "Tender documents", verdict: "Screening", matched: "Matched", veto: "Veto", none: "none", loading: "Loading…", last30: "Last 30 days" },
} as const;
type Lang = keyof typeof T;
type Detail = {
  detail: { title: string; solicitation: string; buyer: string; closing: string; published: string; category: string; region: string; contractPeriod: string; source: string; url: string; scope: string; extra: [string, string][]; documents: { name: string; sizeKb: number; addendum: boolean }[] };
  verdict: { verdict: string; score: number; daysLeft: number; matched: string[]; veto: string[] } | null;
};

export default function Dashboard({ items, status }: { items: BidOpportunity[]; status: string }) {
  const [lang, setLang] = useState<Lang>("zh");
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [source, setSource] = useState("all");
  const [verdict, setVerdict] = useState("all");
  const [sort, setSort] = useState("closing");
  const [shown, setShown] = useState(50);
  const [sel, setSel] = useState<BidOpportunity | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => { const s = localStorage.getItem("bid-lang"); if (s === "en" || s === "zh") setLang(s); }, []);
  const t = T[lang];
  const types = useMemo(() => [...new Set(items.map((i) => i.type))].sort(), [items]);
  const counts = useMemo(() => ({
    all: items.length,
    follow: items.filter((i) => i.verdict === "follow").length,
    watch: items.filter((i) => i.verdict === "watch").length,
    skip: items.filter((i) => i.verdict === "skip").length,
  }), [items]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = items.filter((i) =>
      (type === "all" || i.type === type) && (source === "all" || i.source === source) &&
      (verdict === "all" || i.verdict === verdict) &&
      (!needle || (i.title + " " + i.buyer + " " + i.solicitation).toLowerCase().includes(needle)));
    if (sort === "closing") out.sort((a, b) => a.closing.localeCompare(b.closing));
    else if (sort === "newest") out.sort((a, b) => b.posted.localeCompare(a.posted));
    else out.sort((a, b) => b.score - a.score || a.closing.localeCompare(b.closing));
    return out;
  }, [items, q, type, source, verdict, sort]);
  async function pick(i: BidOpportunity) {
    setSel(i); setDetail(null); setLoading(true);
    try {
      const r = await fetch(`/api/bid/detail?source=${encodeURIComponent(i.source)}&id=${encodeURIComponent(i.ref)}`);
      if (r.ok) setDetail(await r.json());
    } finally { setLoading(false); }
  }
  const nav = (key: string, label: string, n: number) => (
    <button key={key} onClick={() => setVerdict(key)}
      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${verdict === key ? "bg-line/60 font-semibold" : "text-muted hover:bg-line/30"}`}>
      <span>{label}</span><span className="text-xs">{n}</span>
    </button>
  );
  const selCls = "rounded-lg border border-line bg-card px-2 py-1.5 text-sm";
  const vlabel: Record<string, string> = { follow: t.follow, watch: t.watch, skip: t.skip };
  const rows: [string, string][] = detail ? ([
    [t.buyer, detail.detail.buyer], [t.closing, detail.detail.closing], [t.posted, detail.detail.published],
    [lang === "zh" ? "类别" : "Category", detail.detail.category],
    [lang === "zh" ? "交付地区" : "Region", detail.detail.region],
    [lang === "zh" ? "合同期" : "Contract period", detail.detail.contractPeriod],
    ...detail.detail.extra,
  ].filter(([, v]) => v) as [string, string][]) : [];
  return (
    <div className="flex h-screen w-full font-sans">
      <aside className="hidden w-52 shrink-0 flex-col border-r border-line bg-card p-3 md:flex">
        <p className="px-2 text-base font-bold">Twigigi Bid</p>
        <p className="px-2 pb-3 text-xs text-muted">{t.last30} · APC + CanadaBuys</p>
        {nav("all", t.all, counts.all)}{nav("follow", t.follow, counts.follow)}
        {nav("watch", t.watch, counts.watch)}{nav("skip", t.skip, counts.skip)}
        <div className="mt-auto space-y-1">
          <Link href="/bid/teardown" className="block rounded-lg px-3 py-2 text-sm text-muted hover:bg-line/30">{t.teardown}</Link>
          <button className="w-full rounded-lg px-3 py-2 text-left text-sm text-muted hover:bg-line/30"
            onClick={() => { const n = lang === "zh" ? "en" : "zh"; setLang(n); localStorage.setItem("bid-lang", n); }}>
            {lang === "zh" ? "English" : "中文"}
          </button>
        </div>
      </aside>
      <section className="flex w-full max-w-md shrink-0 flex-col border-r border-line lg:w-[26rem]">
        <div className="border-b border-line p-3">
          <h1 className="text-lg font-bold">{t.inbox} <span className="text-sm font-normal text-muted">{filtered.length}</span></h1>
          <input value={q} onChange={(e) => { setQ(e.target.value); setShown(50); }} placeholder={t.search}
            className="mt-2 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <select aria-label={t.type} value={type} onChange={(e) => setType(e.target.value)} className={selCls}>
              <option value="all">{t.type}: {t.all}</option>{types.map((x) => <option key={x}>{x}</option>)}
            </select>
            <select aria-label={t.source} value={source} onChange={(e) => setSource(e.target.value)} className={selCls}>
              <option value="all">{t.source}: {t.all}</option><option>APC</option><option>CanadaBuys</option>
            </select>
            <select aria-label={t.sort} value={sort} onChange={(e) => setSort(e.target.value)} className={selCls}>
              <option value="closing">{t.sort}: {t.closing}</option>
              <option value="newest">{t.sort}: {t.newest}</option>
              <option value="score">{t.sort}: {t.score}</option>
            </select>
          </div>
          <p className="mt-2 text-xs text-muted">{status}</p>
        </div>
        <ul className="flex-1 divide-y divide-line overflow-y-auto">
          {filtered.slice(0, shown).map((i) => (
            <li key={i.source + i.ref + i.title}>
              <button onClick={() => pick(i)} className={`w-full px-4 py-3 text-left ${sel?.ref === i.ref && sel?.source === i.source ? "bg-line/40" : "hover:bg-line/20"}`}>
                <span className="flex items-center gap-2 text-xs">
                  <span className="rounded bg-forest px-1.5 py-0.5 font-bold text-white">{i.type}</span>
                  <span className="font-semibold">{i.source}</span>
                  <span className="ml-auto text-muted">{i.closing}</span>
                </span>
                <span className="mt-1 block text-sm font-semibold leading-snug">{i.title}</span>
                <span className="mt-0.5 block truncate text-xs text-muted">
                  {vlabel[i.verdict]} · {i.daysLeft} {t.days}{i.buyer ? ` · ${i.buyer}` : ""}
                </span>
              </button>
            </li>
          ))}
          {filtered.length === 0 && <li className="px-4 py-6 text-sm text-muted">{t.empty}</li>}
          {filtered.length > shown && (
            <li><button onClick={() => setShown(shown + 50)} className="w-full py-3 text-sm text-muted">
              {lang === "zh" ? `显示更多（${filtered.length - shown}）` : `Show more (${filtered.length - shown})`}
            </button></li>
          )}
        </ul>
      </section>
      <main className="hidden min-w-0 flex-1 overflow-y-auto p-6 lg:block">
        {!sel && <p className="text-sm text-muted">{t.pick}</p>}
        {sel && (
          <>
            <p className="text-xs font-semibold text-muted">{sel.type} · {sel.source} · {sel.solicitation}</p>
            <h2 className="mt-1 text-2xl font-bold leading-snug">{sel.title}</h2>
            {loading && <p className="mt-4 text-sm text-muted">{t.loading}</p>}
            {detail?.verdict && (
              <section className="mt-5 rounded-xl border border-line bg-card p-4 text-sm">
                <p className="font-semibold">{t.verdict}：{vlabel[detail.verdict.verdict]}（{detail.verdict.score} · {detail.verdict.daysLeft} {t.days}）</p>
                <p className="mt-1 text-muted">{t.matched}：{detail.verdict.matched.join(", ") || t.none}
                  {detail.verdict.veto.length ? ` · ${t.veto}：${detail.verdict.veto.join("、")}` : ""}</p>
              </section>
            )}
            {detail && (
              <section className="mt-5 rounded-xl border border-line bg-card p-4">
                <h3 className="text-base font-bold">{t.key}</h3>
                <dl className="mt-3 space-y-2 text-sm">
                  {rows.map(([k, v]) => (
                    <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-muted">{k}</dt><dd className="break-words">{v}</dd></div>
                  ))}
                </dl>
              </section>
            )}
            <AttachedDocs source={sel.source} id={sel.ref} />
            {detail?.detail.scope && (
              <section className="mt-5 rounded-xl border border-line bg-card p-4">
                <h3 className="text-base font-bold">{t.scope}</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{detail.detail.scope}</p>
              </section>
            )}
            {detail && (
              <section className="mt-5 rounded-xl border border-line bg-card p-4">
                <h3 className="text-base font-bold">{t.docs}（{detail.detail.documents.length}）</h3>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {detail.detail.documents.map((d) => (
                    <li key={d.name}>{d.addendum && <span className="mr-2 rounded-full bg-moss px-2 py-0.5 text-xs font-semibold text-white">{lang === "zh" ? "补遗" : "Addendum"}</span>}
                      {d.name} <span className="text-xs text-muted">{d.sizeKb ? `${d.sizeKb} KB` : ""}</span></li>
                  ))}
                </ul>
                {detail.detail.url && <a href={detail.detail.url} target="_blank" rel="noreferrer"
                  className="mt-3 inline-block rounded-lg bg-forest px-4 py-1.5 text-sm font-semibold text-white">{t.orig} ↗</a>}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
