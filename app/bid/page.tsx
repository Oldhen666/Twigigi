import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { fetchAPC, fetchCanadaBuys, sortOpportunities, type BidOpportunity } from "@/lib/bid-screen";

export const metadata: Metadata = {
  title: "Bid (private test)",
  robots: { index: false, follow: false },
};

const VERDICT = {
  follow: { label: "跟进", cls: "bg-forest text-white" },
  watch: { label: "观察", cls: "bg-moss text-white" },
  skip: { label: "跳过", cls: "bg-line text-muted" },
} as const;

function Row({ item }: { item: BidOpportunity }) {
  const v = VERDICT[item.verdict];
  return (
    <li className="rounded-2xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${v.cls}`}>{v.label}</span>
        <span className="font-semibold">{item.source}</span>
        <span className="text-muted">截止 {item.closing}（{item.daysLeft} 天）</span>
        <span className="text-muted">分 {item.score}</span>
        {item.lines.map((l) => (
          <span key={l} className="rounded-full border border-line px-2 py-0.5">{l}</span>
        ))}
      </div>
      <p className="mt-2 font-medium leading-snug">
<Link href={`/bid/detail?source=${encodeURIComponent(item.source)}&id=${encodeURIComponent(item.ref)}`} className="underline decoration-line underline-offset-4 hover:decoration-forest">{item.title}</Link>
      </p>
      <p className="mt-1 text-xs text-muted">
        {item.buyer ? `${item.buyer} · ` : ""}{item.solicitation}
        {item.matched.length ? ` · 命中：${item.matched.join(", ")}` : ""}
        {item.veto.length ? ` · 否决：${item.veto.join("、")}` : ""}
        {item.url ? <> · <a href={item.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">原公告 ↗</a></> : null}
      </p>
    </li>
  );
}

export default async function BidPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string; s?: string }>;
}) {
  await requireAdmin();
  const { v = "follow", s = "all" } = await searchParams;
  const [cb, apc] = await Promise.all([
    fetchCanadaBuys().catch(() => [] as BidOpportunity[]),
    fetchAPC().catch(() => ({ items: [] as BidOpportunity[], status: "APC 拉取失败" })),
  ]);
  const all = sortOpportunities([...apc.items, ...cb]);
  const counts = {
    follow: all.filter((i) => i.verdict === "follow").length,
    watch: all.filter((i) => i.verdict === "watch").length,
    skip: all.filter((i) => i.verdict === "skip").length,
  };
  const items = all.filter(
    (i) => (v === "all" || i.verdict === v) && (s === "all" || i.source === s),
  );
  const tab = (href: string, label: string, active: boolean) => (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 text-sm ${active ? "bg-forest font-semibold text-white" : "border border-line text-muted"}`}
    >
      {label}
    </Link>
  );
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-serif text-3xl">Twigigi Bid</h1>
        <nav className="flex gap-2">
          {tab("/bid", "机会收件箱", true)}
          {tab("/bid/teardown", "文件拆标", false)}
        </nav>
      </div>
      <p className="mt-2 text-sm text-muted">
        画像：小型钢结构件加工 + 中国进口半成品 + 本地组装送货。{apc.status}；CanadaBuys 官方开放数据。每小时刷新。
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {tab(`/bid?v=follow&s=${s}`, `跟进 ${counts.follow}`, v === "follow")}
        {tab(`/bid?v=watch&s=${s}`, `观察 ${counts.watch}`, v === "watch")}
        {tab(`/bid?v=skip&s=${s}`, `跳过 ${counts.skip}`, v === "skip")}
        <span className="mx-1 text-line">|</span>
        {tab(`/bid?v=${v}&s=all`, "全部来源", s === "all")}
        {tab(`/bid?v=${v}&s=APC`, "APC", s === "APC")}
        {tab(`/bid?v=${v}&s=CanadaBuys`, "CanadaBuys", s === "CanadaBuys")}
      </div>
      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <Row key={item.source + item.solicitation + item.title} item={item} />
        ))}
      </ul>
      {items.length === 0 && (
        <p className="mt-6 text-sm text-muted">这一档暂时没有。跟进档为空通常说明今天没有真能投的标——这是筛标在干活，不是故障。</p>
      )}
      <p className="mt-8 text-xs text-muted">
        准确性规则：跟进必须标题命中画像词；描述命中最高只到观察；指定品牌、异地全施工、纯服务、维修类、截止 &lt;7 天一票否决。每条都标命中词和否决理由，可逐条审计。
      </p>
    </main>
  );
}
