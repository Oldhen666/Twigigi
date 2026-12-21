"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { saveHub, updateAccountDisplayName, updateAccountUsername, updateSellerBio } from "@/lib/actions";
import {
  HUB_BACKGROUNDS,
  hubButtonClass,
  hubIsDark,
  monogramColour,
  socialUrl,
  type HubLink,
  type HubSettings,
} from "@/lib/hub";
import { CopyText } from "@/components/copy-text";
import { FileInput } from "@/components/file-input";
import { usernameFromShopName } from "@/lib/format";

export type SettingsListing = { title: string; priceLabel: string; image: string };

type Tab = "profile" | "appearance" | "social" | "feedback";
const PREVIEW_TABS: Tab[] = ["profile", "appearance", "social"];

const input =
  "h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm text-ink outline-none ring-forest/25 placeholder:text-muted/70 transition focus:border-forest focus:ring-2 disabled:opacity-60";
const label = "mb-1.5 block text-sm font-medium text-ink";
const hint = "mt-1 block text-xs leading-5 text-muted";
const card = "rounded-2xl border border-line bg-card p-5";
const primaryBtn =
  "inline-flex h-11 items-center justify-center rounded-[10px] bg-forest px-5 text-sm font-medium text-card transition hover:bg-forest-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest disabled:cursor-not-allowed disabled:opacity-50";
const ghostBtn =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-line bg-white px-4 text-sm font-medium text-ink transition hover:border-forest hover:text-forest focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest disabled:opacity-50";

const ACCENT_SWATCHES = ["#1b4332", "#2d6a4f", "#386641", "#5f6c37", "#c4552a", "#9c4a1f", "#8a5a2b", "#7a4a3a", "#23201c"];

function Icon({ d }: { d: string }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <path d={d} />
    </svg>
  );
}
const ICONS = {
  profile: "M4 21v-1a7 7 0 0 1 14 0v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  appearance: "M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.9 1.8-1.8 0-.8-.6-1.2-.6-2 0-.9.7-1.4 1.7-1.4H17a4 4 0 0 0 4-4c0-4.4-4-8.8-9-8.8Z",
  social: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  feedback: "m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z",
  payments: "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 3h18M7 15h4",
  billing: "M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21V3Zm3 5h6M9 12h6",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-1.5-9.5A1.8 1.8 0 1 1 12 8c.9.4 1.5 1 1.5 2 0 1.2-1.5 1.5-1.5 3M12 16.8h.01",
};

function SocialIcon({ kind }: { kind: "instagram" | "facebook" | "tiktok" }) {
  if (kind === "instagram")
    return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" /></svg>);
  if (kind === "facebook")
    return (<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M14 8h2.5V4.5H14A4.5 4.5 0 0 0 9.5 9v2H7v3.5h2.5V21H13v-6.5h2.5l.5-3.5h-3V9c0-.6.4-1 1-1Z" /></svg>);
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M16.6 3c.4 2.2 1.8 3.6 4.1 3.8v3c-1.6 0-3-.5-4.1-1.3v6.3c0 3.4-2.4 5.7-5.6 5.7A5.5 5.5 0 0 1 5.5 15c0-3.2 2.6-5.6 6-5.4v3.1c-1.6-.3-3 .8-3 2.3 0 1.3 1 2.3 2.4 2.3 1.5 0 2.6-1.1 2.6-2.9V3h3.1Z" /></svg>);
}

export function HubSettingsForm({
  initial,
  bio,
  displayName,
  username,
  listings,
  saved,
  error,
}: {
  initial: HubSettings;
  bio: string;
  displayName: string;
  username: string;
  listings: SettingsListing[];
  saved: boolean;
  error: boolean;
}) {
  const [hub, setHub] = useState<HubSettings>(initial);
  const [name, setName] = useState(displayName);
  const [bioText, setBioText] = useState(bio);
  const [tab, setTab] = useState<Tab>("profile");
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("mobile");
  const [showPreview, setShowPreview] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [esOpen, setEsOpen] = useState(Boolean(initial.bioEs));
  const [avatarPreview, setAvatarPreview] = useState("");
  const [avatarKey, setAvatarKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [toast, setToast] = useState(saved);
  const dragIndex = useRef<number | null>(null);

  const set = (patch: Partial<HubSettings>) => setHub((cur) => ({ ...cur, ...patch }));
  const setLink = (index: number, patch: Partial<HubLink>) =>
    set({ links: hub.links.map((l, i) => (i === index ? { ...l, ...patch } : l)) });

  const dirty = useMemo(
    () =>
      JSON.stringify(hub) !== JSON.stringify(initial) ||
      name.trim() !== displayName ||
      usernameFromShopName(name.trim()) !== username ||
      bioText.trim() !== bio ||
      Boolean(avatarPreview),
    [hub, initial, name, displayName, bioText, bio, avatarPreview, username],
  );

  useEffect(() => {
    if (saved) setSaving(false);
  }, [saved]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(false), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    if (!dirty || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      if (name.trim() !== displayName) {
        const fd = new FormData();
        fd.set("displayName", name.trim());
        fd.set("next", "/dashboard/settings");
        const result = await updateAccountDisplayName({}, fd);
        if (result.fieldErrors?.displayName) throw new Error("Shop name needs 2–60 characters.");
      }
      const derived = usernameFromShopName(name.trim());
      if (derived && derived !== username) {
        const ufd = new FormData();
        ufd.set("username", derived);
        ufd.set("next", "/dashboard/settings");
        const uresult = await updateAccountUsername({}, ufd);
        const uerr = uresult.fieldErrors?.displayName ?? uresult.fieldErrors?.username ?? uresult.error;
        if (uerr) throw new Error(uerr);
      }
      if (bioText.trim() !== bio) {
        const fd = new FormData();
        fd.set("bio", bioText.trim());
        fd.set("next", "/dashboard/settings");
        await updateSellerBio({}, fd);
      }
      const fd = new FormData(formEl);
      fd.set("hubJson", JSON.stringify(hub));
      await saveHub(fd); // redirects to ?saved=hub
    } catch (err) {
      if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw err;
      setSaveError(err instanceof Error && err.message ? err.message : "Unable to save changes. Please try again.");
      setSaving(false);
    }
  }

  const leaveGuard = (event: React.MouseEvent) => {
    if (dirty && !window.confirm("You have unsaved changes. Leave without saving?")) event.preventDefault();
  };

  const navItem = (active: boolean) =>
    `flex items-center gap-2.5 whitespace-nowrap rounded-[10px] px-3 py-2.5 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-forest ${
      active ? "bg-moss font-medium text-forest" : "text-ink hover:bg-paper-deep"
    }`;

  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: "profile", label: "Public profile", icon: ICONS.profile },
    { id: "appearance", label: "Appearance", icon: ICONS.appearance },
    { id: "social", label: "Social & links", icon: ICONS.social },
    { id: "feedback", label: "Customer feedback", icon: ICONS.feedback },
  ];
  const business = [
    { label: "Payments", icon: ICONS.payments, href: "/dashboard/payments" },
    { label: "Billing", icon: ICONS.billing, href: "/dashboard/payments?tab=receipts" },
    { label: "Help center", icon: ICONS.help, href: "/dashboard/help" },
  ];
  const showSidePreview = PREVIEW_TABS.includes(tab);
  const avatarSrc = avatarPreview || hub.avatarUrl;

  const preview = (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-medium">Live preview</p>
        <span className="flex rounded-[10px] border border-line bg-white p-0.5" role="group" aria-label="Preview size">
          {(["desktop", "mobile"] as const).map((mode) => (
            <button key={mode} type="button" onClick={() => setPreviewMode(mode)} aria-pressed={previewMode === mode}
              className={`h-7 rounded-lg px-3 text-xs font-medium capitalize transition ${previewMode === mode ? "bg-moss text-forest" : "text-muted hover:text-ink"}`}>
              {mode}
            </button>
          ))}
        </span>
      </div>
      <Preview hub={hub} name={name} username={usernameFromShopName(name) || username} bio={bioText} avatarSrc={avatarSrc} listings={listings} narrow={previewMode === "mobile"} />
      <p className="mt-2 text-center text-xs text-muted">twigigi.com/{usernameFromShopName(name) || username}</p>
    </div>
  );

  return (
    <form onSubmit={onSave} noValidate>
      <input type="hidden" name="hubJson" value={JSON.stringify(hub)} />
      {toast ? (
        <p className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-forest px-4 py-2.5 text-sm font-medium text-card shadow-lg" role="status">
          All changes saved
        </p>
      ) : null}
      {error ? (
        <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-danger" role="alert">
          That logo image could not be saved. Use a JPG, PNG, or WebP under 5 MB.
        </p>
      ) : null}

      <div className={`grid gap-5 md:grid-cols-[210px_minmax(0,1fr)] ${showSidePreview ? "lg:grid-cols-[210px_minmax(0,1fr)_280px]" : ""}`}>
        <nav aria-label="Settings" className="md:sticky md:top-6 md:self-start">
          <div className="-mx-5 flex gap-1 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-col md:overflow-visible md:px-0">
            <p className="hidden px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted md:block">Shop settings</p>
            {tabs.map((item) => (
              <button key={item.id} type="button" onClick={() => setTab(item.id)} aria-current={tab === item.id ? "page" : undefined} className={navItem(tab === item.id)}>
                <Icon d={item.icon} />{item.label}
              </button>
            ))}
            <p className="hidden px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted md:block">Business</p>
            {business.map((item) => (
              <Link key={item.label} href={item.href} onClick={leaveGuard} className={navItem(false)}>
                <Icon d={item.icon} />{item.label}
              </Link>
            ))}
          </div>
        </nav>

        <div className="min-w-0">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{tabs.find((t) => t.id === tab)?.label}</h2>
            {showSidePreview ? (
              <button type="button" onClick={() => setShowPreview((v) => !v)} aria-expanded={showPreview} className={`${ghostBtn} lg:hidden`}>
                {showPreview ? "Hide preview" : "Preview"}
              </button>
            ) : null}
          </div>

          {showSidePreview && showPreview ? <div className="mb-4 lg:hidden">{preview}</div> : null}

          {tab === "profile" ? (
            <div className="space-y-4">
              <section className={card}>
                <label className="block"><span className={label}>Shop name</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={input} />
                </label>
                <div className="mt-5">
                  <span className={label}>Shop logo / avatar</span>
                  <div className="flex flex-wrap items-center gap-4">
                    {avatarSrc ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={avatarSrc} alt="" className="size-16 rounded-full object-cover" />
                    ) : (
                      <span className="grid size-16 place-items-center rounded-full font-serif text-2xl text-white" style={{ background: monogramColour(username, hub.accent) }} aria-hidden>
                        {(name.trim().charAt(0) || "T").toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <FileInput key={avatarKey} name="avatarFile" accept="image/jpeg,image/png,image/webp" ariaLabel="Upload shop logo or avatar"
                        onChange={(files) => setAvatarPreview(files[0] ? URL.createObjectURL(files[0]) : "")} />
                      <span className={hint}>JPG, PNG or WebP. Max 5 MB.</span>
                      <span className="mt-1 flex gap-3 text-sm">
                        <button type="button" onClick={() => setUrlOpen((v) => !v)} aria-expanded={urlOpen} className="font-medium text-forest hover:underline">Use image URL</button>
                        {avatarSrc ? (
                          <button type="button" className="font-medium text-danger hover:underline"
                            onClick={() => { set({ avatarUrl: "" }); setAvatarPreview(""); setAvatarKey((k) => k + 1); }}>
                            Remove
                          </button>
                        ) : null}
                      </span>
                    </div>
                  </div>
                  {urlOpen ? (
                    <input value={hub.avatarUrl} onChange={(e) => set({ avatarUrl: e.target.value })} placeholder="/uploads/… or https://…" aria-label="Logo or avatar image URL" className={`${input} mt-3`} />
                  ) : null}
                </div>
                <label className="mt-5 block"><span className={label}>Shop bio</span>
                  <textarea value={bioText} onChange={(e) => setBioText(e.target.value)} maxLength={280} rows={3}
                    placeholder="Tell customers what you make, where you are, and how ordering works." className={`${input} h-auto py-2.5 leading-6`} />
                </label>
                {esOpen ? (
                  <label className="mt-4 block"><span className={label}>Bio in Spanish</span>
                    <input value={hub.bioEs} onChange={(e) => set({ bioEs: e.target.value })} placeholder={bioText || "Todo está en los detalles"} className={input} />
                    <span className={hint}>Shown when a customer switches your page to ES. Blank = English bio.</span>
                  </label>
                ) : (
                  <button type="button" onClick={() => setEsOpen(true)} className="mt-4 text-sm font-medium text-forest hover:underline">+ Add Spanish translation</button>
                )}
              </section>
              <section className={card}>
                <span className={label}>Public shop URL</span>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm text-muted">twigigi.com/{username}</span>
                  <CopyText value={`/${username}`} label="Copy link" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-white px-3 text-sm font-medium text-forest transition hover:border-forest" />
                  <Link href={`/${username}`} onClick={leaveGuard} className="text-sm font-medium text-forest hover:underline">View page</Link>
                  <Link href={`/${username}?lang=es`} onClick={leaveGuard} className="text-sm font-medium text-forest hover:underline">ES version</Link>
                </div>
                <span className={hint}>Your link updates with your shop name.</span>
              </section>
            </div>
          ) : null}

          {tab === "appearance" ? (
            <div className="space-y-4">
              <section className={card}>
                <span className={label}>Accent colour</span>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_SWATCHES.map((colour) => (
                    <button key={colour} type="button" aria-label={`Accent ${colour}`} aria-pressed={hub.accent === colour}
                      onClick={() => set({ accent: colour })}
                      className={`size-9 rounded-full border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest ${hub.accent === colour ? "ring-2 ring-forest ring-offset-2" : "border-line hover:scale-105"}`}
                      style={{ background: colour }} />
                  ))}
                  <input type="color" value={hub.accent || "#1b4332"} onChange={(e) => set({ accent: e.target.value })}
                    aria-label="Custom accent colour" className="h-10 w-12 cursor-pointer rounded-[10px] border border-line bg-white p-1" />
                  <input value={hub.accent} onChange={(e) => set({ accent: e.target.value })} placeholder="#1b4332" aria-label="Accent colour hex" className={`${input} w-32`} />
                </div>
              </section>
              <section className={card}>
                <span className={label}>Background</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {HUB_BACKGROUNDS.map((bg) => (
                    <button key={bg.id || "default"} type="button" aria-pressed={hub.background === bg.value}
                      onClick={() => set({ background: bg.value })}
                      className={`rounded-xl border p-2 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-forest ${hub.background === bg.value ? "border-forest ring-1 ring-forest" : "border-line hover:border-forest/50"}`}>
                      <span className="block h-10 rounded-lg border border-line" style={{ background: bg.value || "#e9efe4" }} />
                      <span className="mt-1.5 block text-xs font-medium">{bg.label}</span>
                    </button>
                  ))}
                </div>
                <label className="mt-3 flex items-center gap-2 text-sm text-muted">
                  Custom
                  <input type="color" value={hub.background || "#f3eee6"} onChange={(e) => set({ background: e.target.value })}
                    aria-label="Custom background colour" className="h-10 w-12 cursor-pointer rounded-[10px] border border-line bg-white p-1" />
                  <span>{hub.background || "Default"}</span>
                </label>
              </section>
              <section className={card}>
                <span className={label}>Button style</span>
                <div className="grid grid-cols-3 gap-2">
                  {(["rounded", "pill", "square"] as const).map((style) => (
                    <button key={style} type="button" aria-pressed={hub.buttonStyle === style}
                      onClick={() => set({ buttonStyle: style })}
                      className={`rounded-xl border p-3 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-forest ${hub.buttonStyle === style ? "border-forest ring-1 ring-forest" : "border-line hover:border-forest/50"}`}>
                      <span className={`flex h-9 items-center justify-center text-xs font-medium text-white ${hubButtonClass(style)}`} style={{ background: hub.accent || "#1b4332" }}>Order</span>
                      <span className="mt-2 block text-xs font-medium capitalize">{style}</span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          ) : null}

          {tab === "social" ? (
            <div className="space-y-4">
              <section className={card}>
                <div className="space-y-3">
                  {(["instagram", "facebook", "tiktok"] as const).map((kind) => (
                    <label key={kind} className="flex items-center gap-3">
                      <span className="flex w-28 shrink-0 items-center gap-2 text-sm font-medium">
                        <SocialIcon kind={kind} />{kind === "tiktok" ? "TikTok" : kind[0].toUpperCase() + kind.slice(1)}
                      </span>
                      <input value={hub[kind]} onChange={(e) => set({ [kind]: e.target.value })} placeholder="@handle or full URL" className={input} />
                    </label>
                  ))}
                </div>
              </section>
              <section className={card}>
                <h3 className="text-sm font-semibold">Custom links</h3>
                <p className="mt-1 text-xs leading-5 text-muted">Buttons that link out — your website, a booking page. Listing buttons appear automatically. Drag to reorder.</p>
                <div className="mt-3 space-y-2">
                  {hub.links.map((link, index) => (
                    <div key={index} draggable
                      onDragStart={() => { dragIndex.current = index; }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        const from = dragIndex.current;
                        if (from == null || from === index) return;
                        const links = [...hub.links];
                        const [moved] = links.splice(from, 1);
                        links.splice(index, 0, moved);
                        set({ links });
                        dragIndex.current = null;
                      }}
                      className="flex items-start gap-2 rounded-xl border border-line bg-white p-3">
                      <span className="mt-2.5 cursor-grab text-muted" aria-hidden>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
                      </span>
                      <span className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                        <input value={link.title} onChange={(e) => setLink(index, { title: e.target.value })} placeholder="Link title" aria-label="Link title" className={input} />
                        <input value={link.url} onChange={(e) => setLink(index, { url: e.target.value })} placeholder="https://…" aria-label="Destination URL" className={input} />
                        <input value={link.titleEs} onChange={(e) => setLink(index, { titleEs: e.target.value })} placeholder="Título en español (opcional)" aria-label="Link title in Spanish" className={`${input} sm:col-span-2`} />
                      </span>
                      <button type="button" onClick={() => set({ links: hub.links.filter((_, i) => i !== index) })}
                        className="mt-1 shrink-0 rounded-[10px] px-2 py-2 text-sm font-medium text-danger transition hover:bg-red-50">Remove</button>
                    </div>
                  ))}
                  {hub.links.length < 12 ? (
                    <button type="button" onClick={() => set({ links: [...hub.links, { title: "", titleEs: "", url: "" }] })} className={ghostBtn}>+ Add link</button>
                  ) : null}
                </div>
              </section>
            </div>
          ) : null}

          {tab === "feedback" ? (
            <div className="space-y-4">
              <section className={card}>
                <div className="flex items-center justify-between gap-4">
                  <span>
                    <span className="block text-sm font-medium">Show feedback button</span>
                    <span className="mt-0.5 block text-xs leading-5 text-muted">A button on your public page where customers can rate and comment.</span>
                  </span>
                  <button type="button" role="switch" aria-checked={hub.showFeedback} aria-label="Show feedback button"
                    onClick={() => set({ showFeedback: !hub.showFeedback })}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest ${hub.showFeedback ? "bg-forest" : "bg-line"}`}>
                    <span className={`absolute top-0.5 size-6 rounded-full bg-white transition-all ${hub.showFeedback ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                </div>
                <div className="mt-5 border-t border-line pt-4">
                  <span className={label}>Feedback link</span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm text-muted">twigigi.com/{username}/feedback</span>
                    <CopyText value={`/${username}/feedback`} label="Copy feedback link" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-white px-3 text-sm font-medium text-forest transition hover:border-forest" />
                  </div>
                </div>
              </section>
              <Link href="/dashboard/feedback" onClick={leaveGuard} className={`${card} block transition hover:border-forest/50`}>
                <span className="text-sm font-semibold">Client feedback</span>
                <span className="mt-1 block text-sm text-muted">Ratings, comments, photos, and email signups from your feedback link.</span>
              </Link>
            </div>
          ) : null}

          <div className="sticky bottom-4 mt-5 flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3">
            <p className="text-sm" role="status" aria-live="polite">
              {saveError ? <span className="text-danger">{saveError}</span>
                : saving ? <span className="text-muted">Saving…</span>
                : dirty ? <span className="text-muted"><span className="mr-1.5 inline-block size-2 rounded-full bg-clay align-middle" aria-hidden />Unsaved changes</span>
                : <span className="text-muted">All changes saved</span>}
            </p>
            <button type="submit" disabled={!dirty || saving} className={primaryBtn}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>

        {showSidePreview ? (
          <aside className="hidden lg:sticky lg:top-6 lg:block lg:self-start">{preview}</aside>
        ) : null}
      </div>
    </form>
  );
}

function Preview({
  hub, name, username, bio, avatarSrc, listings, narrow,
}: {
  hub: HubSettings; name: string; username: string; bio: string; avatarSrc: string;
  listings: SettingsListing[]; narrow: boolean;
}) {
  const band = hub.background || "#e9efe4";
  const bandDark = hubIsDark(band);
  const accent = hub.accent || "#1b4332";
  const btn = hubButtonClass(hub.buttonStyle);
  const socials = (["instagram", "facebook", "tiktok"] as const)
    .map((kind) => ({ kind, url: socialUrl(kind, hub[kind]) }))
    .filter((s) => s.url);
  const links = hub.links.filter((l) => l.title && l.url);
  return (
    <div className={`mx-auto overflow-hidden rounded-2xl border border-line bg-card ${narrow ? "max-w-[300px]" : "max-w-full"}`}>
      <div className="px-5 pb-5 pt-7 text-center" style={{ background: band }}>
        {avatarSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatarSrc} alt="" className="mx-auto size-[72px] rounded-full object-cover ring-4 ring-white/70" />
        ) : (
          <span className="mx-auto grid size-[72px] place-items-center rounded-full font-serif text-3xl text-white ring-4 ring-white/70" style={{ background: accent }} aria-hidden>
            {(name.trim().charAt(0) || "T").toUpperCase()}
          </span>
        )}
        <p className={`mt-3 font-serif text-2xl leading-tight ${bandDark ? "text-white" : "text-ink"}`}>{name || "Your shop"}</p>
        <p className={`mt-0.5 text-xs ${bandDark ? "text-white/75" : "text-muted"}`}>@{username}</p>
        {bio ? <p className={`mx-auto mt-2 max-w-xs text-sm leading-6 ${bandDark ? "text-white/90" : "text-ink"}`}>{bio}</p> : null}
        {socials.length > 0 ? (
          <div className="mt-4 flex items-center justify-center gap-2.5">
            {socials.map((s) => (
              <span key={s.kind} className={`grid size-9 place-items-center rounded-full border ${bandDark ? "border-white/30 text-white" : "border-line bg-white text-ink"}`}>
                <SocialIcon kind={s.kind} />
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <div className="space-y-2.5 px-4 py-4">
        {listings.map((listing, i) => (
          <div key={i} className="flex items-center gap-3 rounded-2xl border border-line bg-card p-2.5">
            {listing.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={listing.image} alt="" className="size-12 shrink-0 rounded-xl object-cover" />
            ) : (
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-moss font-serif text-lg text-forest" aria-hidden>
                {(listing.title.trim().charAt(0) || "T").toUpperCase()}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{listing.title}</span>
              <span className="block font-serif text-sm" style={{ color: accent }}>{listing.priceLabel}</span>
            </span>
            <span className={`inline-flex h-8 shrink-0 items-center px-3 text-xs font-medium text-white ${btn}`} style={{ background: accent }}>Order</span>
          </div>
        ))}
        {links.map((link, i) => (
          <div key={i} className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-medium text-ink">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-paper-deep text-xs" aria-hidden>↗</span>
            <span className="min-w-0 flex-1 truncate">{link.title}</span>
            <span aria-hidden className="text-muted">›</span>
          </div>
        ))}
        {hub.showFeedback ? (
          <div className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-medium text-ink">
            <span className="grid size-7 shrink-0 place-items-center rounded-full text-xs text-white" style={{ background: accent }} aria-hidden>★</span>
            <span className="min-w-0 flex-1 truncate">Booked with us before? We&apos;d love your feedback!</span>
            <span aria-hidden className="text-muted">›</span>
          </div>
        ) : null}
        {listings.length === 0 && links.length === 0 && !hub.showFeedback ? (
          <p className="py-3 text-center text-xs text-muted">Your listings and links will appear here.</p>
        ) : null}
      </div>
    </div>
  );
}
