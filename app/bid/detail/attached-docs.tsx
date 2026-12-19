"use client";
import { useEffect, useState } from "react";

type Item = { quote?: string; text?: string; page: number; category: string };
type Doc = { name: string; size: number; teardown: { pages: number; items: Item[] } | null };

export default function AttachedDocs({ source, id, lang = "zh" }: { source: string; id: string; lang?: "zh" | "en" }) {
  const zh = lang === "zh";
  const [docs, setDocs] = useState<Doc[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () =>
    fetch(`/api/bid/documents?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((d) => setDocs(d.files ?? []))
      .catch(() => {});
  useEffect(() => {
    load();
    // Auto-download public attachments once on open (CanadaBuys); APC returns
    // an explicit inaccessible note instead of pretending.
    fetch("/api/bid/fetch-docs", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ source, id }) })
      .then((r) => r.json()).then((d) => {
        if (d.downloaded?.length) setMsg(zh ? `已自动下载 ${d.downloaded.length} 个标书文件` : `Auto-downloaded ${d.downloaded.length} document(s)`);
        else if (d.inaccessible) setMsg(d.inaccessible);
        else if (d.failed?.length) setMsg(zh ? `${d.failed.length} 个附件下载失败：${d.failed[0].reason}` : `${d.failed.length} attachment(s) failed: ${d.failed[0].reason}`);
        load();
      }).catch(() => {});
  }, []);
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
      else if (d.teardown) setMsg(`拆标完成：${d.teardown.pages} 页，强制要求 ${d.teardown.items?.length ?? 0} 条`);
    }
    setBusy(false); load();
  }
  const cats = (items: Item[]) => {
    const m = new Map<string, Item[]>();
    for (const i of items) m.set(i.category, [...(m.get(i.category) ?? []), i]);
    return [...m.entries()];
  };
  return (
    <section className="mt-5 rounded-md border border-slate-200 bg-white p-4">
      <h2 className="text-lg">{zh ? "已附上的标书文件" : "Attached tender documents"}（{docs.length}）</h2>
      {docs.map((d) => (
        <div key={d.name} className="mt-3">
          <a className="font-semibold underline" target="_blank" rel="noreferrer"
             href={`/api/bid/documents?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&file=${encodeURIComponent(d.name)}`}>
            {d.name}
          </a>
          <a className="ml-2 text-xs font-semibold text-blue-700 underline"
             href={`/api/bid/documents?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&file=${encodeURIComponent(d.name)}&download=1`}>{zh ? "下载" : "Download"}</a>
          <span className="ml-2 text-xs text-slate-500">{Math.round(d.size / 1024)} KB{d.teardown ? zh ? ` · ${d.teardown.pages} 页 · 强制要求 ${d.teardown.items.length} 条` : ` · ${d.teardown.pages} pages · ${d.teardown.items.length} mandatory items` : ""}</span>
          {d.teardown && cats(d.teardown.items).map(([cat, items]) => (
            <div key={cat} className="mt-2">
              <p className="text-sm font-semibold">{cat}（{items.length}）</p>
              <ul className="mt-1 space-y-1 text-sm">
                {items.slice(0, 30).map((i, k) => (
                  <li key={k} className="text-slate-500"><span className="font-medium text-slate-900">p.{i.page}</span> {i.quote ?? i.text}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
      {docs.length > 0 && (
        <a className="mt-4 mr-2 inline-block rounded border border-slate-200 px-4 py-1.5 text-sm font-semibold"
           href={`/api/bid/documents/zip?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`}>
          {zh ? "全部下载 ZIP" : "Download all (ZIP)"}
        </a>
      )}
      <button onClick={async () => { setMsg(zh ? "排队中…" : "Queued…"); const r = await fetch("/api/bid/request-download", { method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify({source,id}) }); const d = await r.json().catch(()=>({})); setMsg(r.ok ? (zh ? "已排队，家里电脑下载后自动附上，稍后刷新" : "Queued") : (d.error || "失败")); }} className="mt-4 mr-2 inline-block rounded bg-blue-700 px-4 py-1.5 text-sm font-semibold text-white">{zh ? "一键下载文件" : "Download documents"}</button>
      <label className="mt-4 inline-block cursor-pointer rounded border border-slate-200 px-4 py-1.5 text-sm font-semibold">
        {busy ? (zh ? "上传中…" : "Uploading…") : (zh ? "附上标书文件（PDF 自动拆标）" : "Attach tender document (auto teardown)")} 
        <input type="file" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
      </label>
      {msg && <p className="mt-2 text-sm text-amber-700">{msg}</p>}
    </section>
  );
}
