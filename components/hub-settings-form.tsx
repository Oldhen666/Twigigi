"use client";

import { useState } from "react";
import { saveHub } from "@/lib/actions";
import { HUB_BACKGROUNDS, type HubLink, type HubSettings } from "@/lib/hub";
import { buttonClass, ghostClass, inputClass, labelClass } from "@/components/ui";
import { FileInput } from "@/components/file-input";

export function HubSettingsForm({ initial, bio }: { initial: HubSettings; bio: string }) {
  const [hub, setHub] = useState<HubSettings>(initial);
  const set = (patch: Partial<HubSettings>) => setHub((cur) => ({ ...cur, ...patch }));
  const setLink = (index: number, patch: Partial<HubLink>) =>
    set({ links: hub.links.map((l, i) => (i === index ? { ...l, ...patch } : l)) });
  return (
    <form action={saveHub} className="space-y-5">
      <input type="hidden" name="hubJson" value={JSON.stringify(hub)} />
      <div className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-serif text-2xl">Your link page</h2>
        <p className="mt-1 text-sm text-muted">This is the page customers see at your Twigigi link — one clean page with a button for each listing, like a link-in-bio page that also takes orders.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block"><span className={labelClass}>Accent colour</span>
            <span className="flex items-center gap-2">
              <input type="color" value={hub.accent || "#1b4332"} onChange={(e) => set({ accent: e.target.value })} className="h-12 w-14 rounded-xl border border-line bg-white p-1" />
              <input value={hub.accent} onChange={(e) => set({ accent: e.target.value })} placeholder="#1b4332" className={inputClass} />
            </span></label>
          <label className="block"><span className={labelClass}>Background</span>
            <span className="flex items-center gap-2">
              <select value={HUB_BACKGROUNDS.some((b) => b.value === hub.background) ? hub.background : "custom"}
                onChange={(e) => { if (e.target.value !== "custom") set({ background: e.target.value }); }}
                className={inputClass}>
                {HUB_BACKGROUNDS.map((b) => <option key={b.id || "default"} value={b.value}>{b.label}</option>)}
                <option value="custom">Custom colour…</option>
              </select>
              <input type="color" value={hub.background || "#f3eee6"} onChange={(e) => set({ background: e.target.value })} className="h-12 w-14 shrink-0 rounded-xl border border-line bg-white p-1" />
            </span></label>
          <label className="block"><span className={labelClass}>Button style</span>
            <select value={hub.buttonStyle} onChange={(e) => set({ buttonStyle: e.target.value as HubSettings["buttonStyle"] })} className={inputClass}>
              <option value="rounded">Rounded</option>
              <option value="pill">Pill</option>
              <option value="square">Square</option>
            </select></label>
          <div className="block"><span className={labelClass}>Logo / avatar (optional)</span>
            {hub.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={hub.avatarUrl} alt="" className="mb-2 size-14 rounded-full object-cover" />
            ) : null}
            <FileInput name="avatarFile" accept="image/jpeg,image/png,image/webp" ariaLabel="Upload logo or avatar" />
            <span className="mt-1 block text-sm text-muted">Upload a JPG, PNG, or WebP under 5 MB — or paste an image URL below. Blank is fine: your pages show your initials instead.</span>
            <input value={hub.avatarUrl} onChange={(e) => set({ avatarUrl: e.target.value })} placeholder="/uploads/… or https://…" aria-label="Logo or avatar image URL" className={`${inputClass} mt-2`} /></div>
        </div>
        <label className="mt-4 block"><span className={labelClass}>Bio in Spanish (opcional)</span>
          <input value={hub.bioEs} onChange={(e) => set({ bioEs: e.target.value })} placeholder={bio || "Todo está en los detalles ✨"} className={inputClass} />
          <span className="mt-1 block text-sm text-muted">Shown when a customer switches your page to ES. Blank = English bio.</span></label>
        <label className="mt-4 flex items-center gap-3 text-sm">
          <input type="checkbox" checked={hub.showFeedback} onChange={(e) => set({ showFeedback: e.target.checked })} className="h-5 w-5 accent-forest" />
          Show the feedback button on my page
        </label>
      </div>

      <div className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-serif text-2xl">Social links</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {(["instagram", "facebook", "tiktok"] as const).map((kind) => (
            <label key={kind} className="block"><span className={labelClass}>{kind[0].toUpperCase() + kind.slice(1)}</span>
              <input value={hub[kind]} onChange={(e) => set({ [kind]: e.target.value })} placeholder="@handle or full URL" className={inputClass} /></label>
          ))}
        </div>
      </div>

      <div className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-serif text-2xl">Extra link buttons</h2>
        <p className="mt-1 text-sm text-muted">Buttons that link out — TikTok, your website, a booking page. Listing buttons appear automatically.</p>
        <div className="mt-4 space-y-3">
          {hub.links.map((link, index) => (
            <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto]">
              <input value={link.title} onChange={(e) => setLink(index, { title: e.target.value })} placeholder="Button title" aria-label="Button title" className={inputClass} />
              <input value={link.titleEs} onChange={(e) => setLink(index, { titleEs: e.target.value })} placeholder="Título en español" aria-label="Button title in Spanish" className={inputClass} />
              <input value={link.url} onChange={(e) => setLink(index, { url: e.target.value })} placeholder="https://…" aria-label="Button URL" className={inputClass} />
              <button type="button" onClick={() => set({ links: hub.links.filter((_, i) => i !== index) })} className="text-sm text-danger">Remove</button>
            </div>
          ))}
          {hub.links.length < 12 ? (
            <button type="button" onClick={() => set({ links: [...hub.links, { title: "", titleEs: "", url: "" }] })} className={`${ghostClass} w-full`}>Add link button</button>
          ) : null}
        </div>
      </div>
      <button className={`${buttonClass} h-14 w-full rounded-2xl text-lg`}>Save link page</button>
    </form>
  );
}
