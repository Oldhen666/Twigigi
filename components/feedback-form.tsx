"use client";

import { useActionState, useState } from "react";
import { submitFeedback } from "@/lib/actions";
import { ui, type Lang } from "@/lib/i18n";
import type { FormState } from "@/lib/types";
import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { FileInput } from "@/components/file-input";

export function FeedbackForm({ sellerId, lang, accent }: { sellerId: string; lang: Lang; accent: string }) {
  const [state, action, pending] = useActionState(submitFeedback, {} as FormState);
  const [rating, setRating] = useState(0);
  const t = ui(lang);
  if (state.saved) {
    return (
      <div className="rounded-3xl border border-line bg-card p-6 text-center">
        <p className="font-serif text-3xl">{t.thanks}</p>
        <p className="mt-2 text-muted">{t.thanksBody}</p>
      </div>
    );
  }
  const err = state.fieldErrors;
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="sellerId" value={sellerId} />
      <input type="hidden" name="rating" value={rating} />
      {state.error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-danger">{state.error}</p> : null}
      <label className="block"><span className={labelClass}>{t.name} *</span>
        <input name="name" autoComplete="name" className={inputClass} />
        {err?.name ? <span className="mt-1 block text-sm text-danger">{err.name}</span> : null}</label>
      <label className="block"><span className={labelClass}>{t.email}</span>
        <input name="email" type="email" autoComplete="email" className={inputClass} />
        {err?.email ? <span className="mt-1 block text-sm text-danger">{err.email}</span> : null}</label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className={labelClass}>{t.eventDate}</span>
          <input name="eventDate" type="date" className={inputClass} /></label>
        <label className="block"><span className={labelClass}>{t.eventType}</span>
          <input name="eventType" className={inputClass} placeholder="Birthday, wedding, baby shower…" /></label>
      </div>
      <fieldset>
        <legend className={labelClass}>{t.rating}</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-label={`${n}/5`} aria-pressed={rating === n}
              onClick={() => setRating(n)} className="p-1 text-3xl leading-none"
              style={{ color: n <= rating ? (accent || "#1b4332") : "#d8d0c2" }}>★</button>
          ))}
        </div>
      </fieldset>
      <label className="block"><span className={labelClass}>{t.loved}</span>
        <textarea name="loved" rows={3} className={`${inputClass} h-auto py-3`} /></label>
      <label className="block"><span className={labelClass}>{t.improve}</span>
        <textarea name="improve" rows={3} className={`${inputClass} h-auto py-3`} /></label>
      <fieldset>
        <legend className={labelClass}>{t.recommend}</legend>
        <div className="flex gap-4 text-sm">
          {([["yes", t.yes], ["maybe", "?"], ["no", t.no]] as const).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input type="radio" name="recommend" value={value} className="h-5 w-5 accent-forest" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block"><span className={labelClass}>{t.photos}</span>
        <FileInput name="photos" accept="image/png,image/jpeg,image/webp" multiple />
        {err?.photos ? <span className="mt-1 block text-sm text-danger">{err.photos}</span> : null}</label>
      <label className="block"><span className={labelClass}>{t.stayUpToDate}</span>
        <input name="signupEmail" type="email" autoComplete="email" placeholder={t.signupHint} className={inputClass} />
        {err?.signupEmail ? <span className="mt-1 block text-sm text-danger">{err.signupEmail}</span> : null}</label>
      <button disabled={pending} className={`${buttonClass} h-14 w-full rounded-2xl text-lg`}
        style={accent ? { background: accent } : undefined}>
        {pending ? "…" : t.sendFeedback}
      </button>
    </form>
  );
}
