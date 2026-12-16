"use client";

import Link from "next/link";
import { useState } from "react";

type Item = { category: string; quote: string; page: number; signal: string };
type Result = { name: string; pages: number; items: Item[]; counts: Record<string, number> };

export default function TeardownPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    setResult(null);
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch("/api/bid/teardown", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) setError(json.error || "解析失败");
      else setResult(json as Result);
    } catch {
      setError("网络错误，请重试");
    } finally {
      setBusy(false);
    }
  }

  const categories = result ? [...new Set(result.items.map((i) => i.category))] : [];

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-serif text-3xl">Twigigi Bid · 文件拆标</h1>
        <nav className="flex gap-2">
          <Link href="/bid" className="rounded-full border border-line px-3 py-1 text-sm text-muted">机会收件箱</Link>
          <span className="rounded-full bg-forest px-3 py-1 text-sm font-semibold text-white">文件拆标</span>
        </nav>
      </div>
      <p className="mt-2 text-sm text-muted">
        上传招标 PDF，自动抽出强制要求清单。每条都是原文引用 + 页码，不改写、不编造，可逐条回原文核对。
      </p>
      <label className="mt-6 block cursor-pointer rounded-2xl border border-dashed border-line bg-card p-8 text-center">
        <span className="font-medium">{busy ? "拆解中…" : "点这里选择招标 PDF（≤25MB）"}</span>
        <input
          type="file"
          accept="application/pdf"
          className="hidden"
          disabled={busy}
          onChange={(e) => onFile(e.target.files?.[0])}
        />
      </label>
      {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {result && (
        <section className="mt-6">
          <p className="text-sm font-semibold">
            {result.name} · {result.pages} 页 · 抽出 {result.items.length} 条
          </p>
          {categories.map((cat) => (
            <div key={cat} className="mt-5">
              <h2 className="font-serif text-lg">{cat}（{result.counts[cat]}）</h2>
              <ul className="mt-2 space-y-2">
                {result.items
                  .filter((i) => i.category === cat)
                  .map((i, idx) => (
                    <li key={idx} className="rounded-xl border border-line bg-card p-3 text-sm leading-relaxed">
                      <span className="mr-2 rounded-full bg-moss px-2 py-0.5 text-xs font-semibold text-white">p.{i.page}</span>
                      {i.quote}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <p className="mt-6 text-xs text-muted">
            准确性说明：规则抽取宁多勿漏，分类不准的进「其他强制表述」也不会丢。提交前请按页码回原文复核强制项——漏一项可能废标。
          </p>
        </section>
      )}
    </main>
  );
}
