"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { BidOpportunity } from "@/lib/bid-screen";

const T = {
  zh: { title: "招标机会", sub: "最近 30 天新出的招标 · APC + CanadaBuys", search: "搜索标题 / 买家 / 编号", all: "全部", type: "类型", source: "来源", verdict: "匹配", sort: "排序", closing: "截止日期", newest: "最新发布", score: "匹配分", follow: "跟进", watch: "观察", skip: "跳过", days: "天后截止", posted: "发布", buyer: "买家", orig: "原公告", empty: "没有符合筛选的标。", count: "个标", teardown: "文件拆标", matched: "命中", veto: "否决" },
  en: { title: "Bid Opportunities", sub: "New tenders from the last 30 days · APC + CanadaBuys", search: "Search title / buyer / number", all: "All", type: "Type", source: "Source", verdict: "Match", sort: "Sort", closing: "Closing date", newest: "Newest", score: "Match score", follow: "Follow", watch: "Watch", skip: "Skip", days: "days left", posted: "Posted", buyer: "Buyer", orig: "Original", empty: "No tenders match the filters.", count: "tenders", teardown: "Teardown", matched: "Matched", veto: "Veto" },
} as const;
type Lang = keyof typeof T;

export default function Dashboard({ items, status }: { items: BidOpportunity[]; status: string }) {
  const [lang, setLang] = useState<Lang>("zh");
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [source, setSource] = useState("all");
  const [verdict, setVerdict] = useState("all");
  const [sort, setSort] = useState("closing");
  const [shown, setShown] = useState(50);
  useEffect(() => {
    const saved = localStorage.getItem("bid-lang");
    if (saved === "en" || saved === "zh") setLang(saved);
  }, []);
  const t = T[lang];
  const types = useMemo(() => [...new Set(items.map((i) => i.type))].sort(), [items]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = items.filter((i) =>
      (type === "all" || i.type === type) &&
      (source === "all" || i.source === source) &&
      (verdict === "all" || i.verdict === verdict) &&
      (!needle || (i.title + " " + i.buyer + " " + i.solicitation).toLowerCase().includes(needle)));
    if (sort === "closing") out.sort((a, b) => a.closing.localeCompare(b.closing));
    else if (sort === "newest") out.sort((a, b) => b.posted.localeCompare(a.posted));
    else out.sort((a, b) => b.score - a.score || a.closing.localeCompare(b.closing));
    return out;
  }, [items, q, type, source, verdict, sort]);
  const sel = "rounded-lg border border-line bg-card px-2 py-1.5 text-sm";
  const vlabel = { follow: t.follow, watch: t.watch, skip: t.skip } as const;
  const vcls = { follow: "bg-forest text-white", watch: "bg-moss text-white", skip: "bg-line text-muted" } as const;
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 font-sans">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t.title}</h1>
          <p className="mt-1 text-sm text-muted">{t.sub} · {items.length} {t.count}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/bid/teardown" className="rounded-lg border border-line px-3 py-1.5 text-sm">{t.teardown}</Link>
          <button className={sel} onClick={() => { const n = lang === "zh" ? "en" : "zh"; setLang(n); localStorage.setItem("bid-lang", n); }}>
            {lang === "zh" ? "EN" : "中文"}
          </button>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">{status}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <input value={q} onChange={(e) => { setQ(e.target.value); setShown(50); }} placeholder={t.search} className={`${sel} min-w-52 flex-1`} />
        <select aria-label={t.type} value={type} onChange={(e) => setType(e.target.value)} className={sel}>
          <option value="all">{t.type}: {t.all}</option>
          {types.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <select aria-label={t.source} value={source} onChange={(e) => setSource(e.target.value)} className={sel}>
          <option value="all">{t.source}: {t.all}</option><option>APC</option><option>CanadaBuys</option>
        </select>
        <select aria-label={t.verdict} value={verdict} onChange={(e) => setVerdict(e.target.value)} className={sel}>
          <option value="all">{t.verdict}: {t.all}</option>
          <option value="follow">{t.follow}</option><option value="watch">{t.watch}</option><option value="skip">{t.skip}</option>
        </select>
        <select aria-label={t.sort} value={sort} onChange={(e) => setSort(e.target.value)} className={sel}>
          <option value="closing">{t.sort}: {t.closing}</option>
          <option value="newest">{t.sort}: {t.newest}</option>
          <option value="score">{t.sort}: {t.score}</option>
        </select>
      </div>
      <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-card">
        {filtered.slice(0, shown).map((i) => (
          <li key={i.source + i.ref + i.title} className="px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded bg-forest px-1.5 py-0.5 font-bold text-white">{i.type}</span>
              <span className={`rounded-full px-2 py-0.5 font-semibold ${vcls[i.verdict]}`}>{vlabel[i.verdict]}</span>
              <span className="font-semibold">{i.source}</span>
              <span className="text-muted">{i.closing} · {i.daysLeft} {t.days}</span>
              {i.posted && <span className="text-muted">{t.posted} {i.posted}</span>}
            </div>
            <p className="mt-1.5 text-base font-semibold leading-snug">
              <Link className="hover:underline" href={`/bid/detail?source=${encodeURIComponent(i.source)}&id=${encodeURIComponent(i.ref)}`}>{i.title}</Link>
            </p>
            <p className="mt-1 text-sm text-muted">
              {i.buyer && <>{t.buyer}: {i.buyer} · </>}{i.solicitation}
              {i.matched.length ? <> · {t.matched}: {i.matched.join(", ")}</> : null}
              {i.veto.length ? <> · {t.veto}: {i.veto.join("、")}</> : null}
              {i.url ? <> · <a className="underline" href={i.url} target="_blank" rel="noreferrer">{t.orig} ↗</a></> : null}
            </p>
          </li>
        ))}
      </ul>
      {filtered.length === 0 && <p className="mt-6 text-sm text-muted">{t.empty}</p>}
      {filtered.length > shown && (
        <button onClick={() => setShown(shown + 50)} className="mt-4 w-full rounded-lg border border-line py-2 text-sm">
          {lang === "zh" ? `显示更多（${filtered.length - shown}）` : `Show more (${filtered.length - shown})`}
        </button>
      )}
    </main>
  );
}
