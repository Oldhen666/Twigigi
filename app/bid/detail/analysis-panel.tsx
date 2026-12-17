"use client";
import { useEffect, useState } from "react";

type Section = { title: string; lines: string[] };
type Analysis = {
  title: string; solicitation: string; buyer: string; generatedAt: string;
  sections: Section[]; documents: { name: string; sizeKb: number }[]; inaccessible?: string;
};
export default function AnalysisPanel({ source, id, lang }: { source: string; id: string; lang: "zh" | "en" }) {
  const zh = lang === "zh";
  const [a, setA] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setBusy(true); setA(null);
    const load = () => fetch(`/api/bid/analysis?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&lang=${lang}`)
      .then((r) => r.json()).then((d) => { setA(d.analysis ?? null); return d.analysis; }).catch(() => null);
    load().then((a) => {
      // auto-download may finish after first analysis; refresh once if no docs yet
      if (a && !a.documents?.length) setTimeout(() => load().finally(() => setBusy(false)), 4000);
      else setBusy(false);
    });
  }, [source, id, lang]);
  const q = `source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&lang=${lang}`;
  return (
    <section className="mt-5 rounded-md border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-bold text-slate-900">{zh ? "分析报告" : "Tender analysis"}</h3>
        <span className="ml-auto flex gap-2">
          <a className="rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white" href={`/api/bid/export?${q}&format=docx`}>{zh ? "导出 Word" : "Export Word"}</a>
          <a className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold" href={`/api/bid/export?${q}&format=pdf`}>{zh ? "导出 PDF" : "Export PDF"}</a>
        </span>
      </div>
      {busy && <p className="mt-2 text-sm text-slate-500">{zh ? "生成分析中…" : "Generating…"}</p>}
      {a?.inaccessible && <p className="mt-2 text-sm text-amber-700">{a.inaccessible}</p>}
      {a?.sections.map((s, i) => (
        <div key={i} className="mt-4">
          <p className="text-sm font-bold">{i + 1}. {s.title}</p>
          <ul className="mt-1 space-y-1 text-sm text-slate-700">
            {s.lines.slice(0, 40).map((l, k) => <li key={k} className="whitespace-pre-wrap break-words">{l}</li>)}
          </ul>
        </div>
      ))}
    </section>
  );
}
