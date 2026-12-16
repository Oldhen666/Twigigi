import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { apcDetail, canadaBuysDetail } from "@/lib/bid-detail";
import { screen } from "@/lib/bid-screen";
import AttachedDocs from "./attached-docs";

export const metadata: Metadata = {
  title: "Bid detail (private test)",
  robots: { index: false, follow: false },
};

export default async function BidDetailPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; id?: string }>;
}) {
  await requireAdmin();
  const { source = "", id = "" } = await searchParams;
  const detail = source === "APC" ? await apcDetail(id) : await canadaBuysDetail(id);
  if (!detail) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-8 font-sans">
        <Link href="/bid" className="text-sm text-slate-500 underline underline-offset-4">← 机会收件箱</Link>
        <p className="mt-6">拉不到这条公告的详情（源站暂时不可达或已下线）。</p>
      </main>
    );
  }
  const verdict = screen({
    title: detail.title,
    description: detail.description,
    solicitation: detail.solicitation,
    buyer: detail.buyer,
    category: detail.category,
    closing: detail.closing,
    source: detail.source,
    url: detail.url,
  });
  const rows: [string, string][] = [
    ["买家", detail.buyer],
    ["截止", detail.closing],
    ["发布", detail.published],
    ["类别", detail.category],
    ["交付地区", detail.region],
    ["合同期", detail.contractPeriod],
    ...detail.extra,
  ].filter(([, v]) => v) as [string, string][];

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 font-sans">
      <Link href="/bid" className="text-sm text-slate-500 underline underline-offset-4">← 机会收件箱</Link>
      <p className="mt-4 text-xs font-semibold text-slate-500">{detail.source} · {detail.solicitation}</p>
      <h1 className="mt-1 text-2xl font-bold leading-snug">{detail.title}</h1>

      {verdict && (
        <section className="mt-5 rounded-md border border-slate-200 bg-white p-4 text-sm leading-relaxed">
          <p className="font-semibold">
            筛标判断：{verdict.verdict === "follow" ? "跟进" : verdict.verdict === "watch" ? "观察" : "跳过"}
            （分 {verdict.score}，还剩 {verdict.daysLeft} 天）
          </p>
          <p className="mt-1 text-slate-500">
            命中：{verdict.matched.join(", ") || "无"}
            {verdict.veto.length ? ` · 否决：${verdict.veto.join("、")}` : " · 无否决项"}
          </p>
        </section>
      )}

      <section className="mt-5 rounded-md border border-slate-200 bg-white p-4">
        <h2 className="text-lg">关键信息</h2>
        <dl className="mt-3 space-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex gap-3">
              <dt className="w-24 shrink-0 text-slate-500">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <AttachedDocs source={source} id={id} />

      {detail.scope && (
        <section className="mt-5 rounded-md border border-slate-200 bg-white p-4">
          <h2 className="text-lg">Scope（工作范围，原文）</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{detail.scope}</p>
        </section>
      )}

      <section className="mt-5 rounded-md border border-slate-200 bg-white p-4">
        <h2 className="text-lg">标书文件（{detail.documents.length}）</h2>
        {detail.documents.length ? (
          <ul className="mt-3 space-y-2 text-sm">
            {detail.documents.map((d) => (
              <li key={d.name} className="flex flex-wrap items-center gap-2">
                {d.addendum && <span className="rounded bg-amber-600 px-2 py-0.5 text-xs font-semibold text-white">补遗</span>}
                <span className="font-medium">{d.name}</span>
                <span className="text-xs text-slate-500">{d.sizeKb ? `${d.sizeKb} KB` : ""}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-500">源站未公开文件清单，文件在提交系统内（{detail.source === "APC" ? "APC / Bonfire / Ariba" : "SAP Ariba"}）。</p>
        )}
        <p className="mt-3 text-xs text-slate-500">
          下载需要供应商账号登录（APC 实测：未登录点下载会要求登录），且下载即自动加入 Interested Suppliers 名单并订阅补遗通知。下载后把 PDF 传到文件拆标抽强制要求。
        </p>
        {detail.url && (
          <a href={detail.url} target="_blank" rel="noreferrer" className="mt-3 inline-block rounded border border-slate-200 px-4 py-1.5 text-sm font-semibold">
            去源站下载文件 ↗
          </a>
        )}
      </section>

      <section className="mt-5 rounded-md border border-slate-200 bg-white p-4 text-sm leading-relaxed">
        <h2 className="text-lg">下一步</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>打开原公告，确认资格与文件清单</li>
          <li>用供应商账号下载招标文件（{detail.source === "APC" ? "APC / Bonfire / Ariba" : "SAP Ariba"}）</li>
          <li>把 PDF 传到<Link href="/bid/teardown" className="underline underline-offset-2">文件拆标</Link>，抽强制要求清单</li>
          <li>提问截止前把疑问书面提交</li>
        </ol>
        {detail.url && (
          <a href={detail.url} target="_blank" rel="noreferrer" className="mt-3 inline-block rounded bg-blue-700 px-4 py-1.5 font-semibold text-white">
            打开原公告 ↗
          </a>
        )}
      </section>
      <p className="mt-6 text-xs text-slate-500">本页全部字段来自源站公开记录，未做生成式改写；投标要求以招标文件原文为准。</p>
    </main>
  );
}
