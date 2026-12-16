import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { fetchCanadaBuys, type BidOpportunity } from "@/lib/bid-screen";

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
        <span className="text-muted">{item.source}</span>
        <span className="text-muted">截止 {item.closing}（{item.daysLeft} 天）</span>
        <span className="text-muted">匹配分 {item.score}</span>
        {item.lines.map((l) => (
          <span key={l} className="rounded-full border border-line px-2 py-0.5">{l}</span>
        ))}
      </div>
      <p className="mt-2 font-medium leading-snug">
        {item.url ? (
          <a href={item.url} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-4 hover:decoration-forest">{item.title}</a>
        ) : item.title}
      </p>
      <p className="mt-1 text-xs text-muted">
        {item.solicitation} {item.category ? `· ${item.category}` : ""}
        {item.veto.length ? ` · 否决：${item.veto.join("、")}` : ""}
        {item.url ? <> · <a href={item.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">查看公告 ↗</a></> : null}
      </p>
    </li>
  );
}

export default async function BidPage() {
  await requireAdmin();
  const items = await fetchCanadaBuys();
  const counts = {
    follow: items.filter((i) => i.verdict === "follow").length,
    watch: items.filter((i) => i.verdict === "watch").length,
    skip: items.filter((i) => i.verdict === "skip").length,
  };
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="font-serif text-3xl">Twigigi Bid · 机会收件箱</h1>
      <p className="mt-2 text-sm text-muted">
        私有测试页，不公开。画像：小型钢结构件加工 + 中国进口半成品 + 本地组装送货。
        数据源：CanadaBuys 官方开放数据（每小时刷新）；APC / AHS 等 Alberta 公告接入中。
        筛标 = 一票否决过滤（指定品牌、异地全施工、纯服务、截止 &lt;7 天）+ 关键词打分，语义打分下一步。
      </p>
      <p className="mt-4 text-sm font-semibold">
        跟进 {counts.follow} · 观察 {counts.watch} · 跳过 {counts.skip}
      </p>
      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <Row key={item.solicitation + item.title} item={item} />
        ))}
      </ul>
      {items.length === 0 && (
        <p className="mt-6 text-sm text-muted">数据源暂时拉不到，稍后刷新。</p>
      )}
    </main>
  );
}
