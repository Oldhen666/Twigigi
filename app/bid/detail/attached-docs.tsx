"use client";
import { useEffect, useState } from "react";

type Item = { text: string; page: number; category: string };
type Doc = { name: string; size: number; teardown: { totalPages: number; items: Item[] } | null };

export default function AttachedDocs({ source, id }: { source: string; id: string }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () =>
    fetch(`/api/bid/documents?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((d) => setDocs(d.files ?? []))
      .catch(() => {});
  useEffect(() => { load(); }, []);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setMsg("");
    for (const f of Array.from(files)) {
      const form = new FormData();
      form.set("source", source); form.set("id", id); form.set("file", f);
      const r = await fetch("/api/bid/documents", { method: "POST", body: form });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) setMsg(`上传失败：${f.name}`);
      else if (d.teardown?.error) setMsg(`拆标失败：${d.teardown.error}`);
      else if (d.teardown) setMsg(`拆标完成：${d.teardown.totalPages} 页，强制要求 ${d.teardown.items?.length ?? 0} 条`);
    }
    setBusy(false); load();
  }
  const cats = (items: Item[]) => {
    const m = new Map<string, Item[]>();
    for (const i of items) m.set(i.category, [...(m.get(i.category) ?? []), i]);
    return [...m.entries()];
  };
  return (
    <section className="mt-5 rounded-2xl border border-line bg-card p-4">
      <h2 className="font-serif text-lg">已 attach 的标书文件（{docs.length}）</h2>
      {docs.map((d) => (
        <div key={d.name} className="mt-3">
          <a className="font-semibold underline" target="_blank" rel="noreferrer"
             href={`/api/bid/documents?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&file=${encodeURIComponent(d.name)}`}>
            {d.name}
          </a>
          <span className="ml-2 text-xs text-muted">{Math.round(d.size / 1024)} KB{d.teardown ? ` · ${d.teardown.totalPages} 页 · 强制要求 ${d.teardown.items.length} 条` : ""}</span>
          {d.teardown && cats(d.teardown.items).map(([cat, items]) => (
            <div key={cat} className="mt-2">
              <p className="text-sm font-semibold">{cat}（{items.length}）</p>
              <ul className="mt-1 space-y-1 text-sm">
                {items.slice(0, 30).map((i, k) => (
                  <li key={k} className="text-muted"><span className="font-medium text-ink">p.{i.page}</span> {i.text}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
      <label className="mt-4 inline-block cursor-pointer rounded-full border border-line px-4 py-1.5 text-sm font-semibold">
        {busy ? "上传中…" : "Attach 标书文件（PDF 自动拆标）"}
        <input type="file" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
      </label>
      {msg && <p className="mt-2 text-sm text-moss">{msg}</p>}
    </section>
  );
}
