import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { Stars } from "@/components/stars";
import { requireSeller } from "@/lib/auth";
import { listEmailSignups, listFeedback } from "@/lib/db";
import { formatDate } from "@/lib/format";

async function FeedbackScreen() {
  const user = await requireSeller();
  const rows = listFeedback(user.id);
  const signups = listEmailSignups(user.id);
  return (
    <main className="page-frame pb-16">
      <h1 className="mt-6 font-serif text-4xl">Client feedback</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
        Share your feedback link after an event:{" "}
        <Link href={`/${user.username}/feedback`} className="font-medium text-forest underline-offset-2 hover:underline">twigigi.com/{user.username}/feedback</Link>
        {" "}(Spanish: <Link href={`/${user.username}/feedback?lang=es`} className="font-medium text-forest underline-offset-2 hover:underline">?lang=es</Link>)
      </p>
      <section className="mt-6 max-w-2xl rounded-3xl border border-line bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-2xl">Email signups ({signups.length})</h2>
          {signups.length > 0 ? (
            // eslint-disable-next-line @next/next/no-html-link-for-pages -- file download
            <a href="/dashboard/feedback/export" download className="inline-flex h-10 items-center rounded-full bg-forest px-4 text-sm font-medium text-card">Download CSV</a>
          ) : null}
        </div>
        {signups.length === 0 ? <p className="mt-2 text-sm text-muted">No signups yet. Customers can join your list from the feedback form.</p> : (
          <ul className="mt-3 space-y-1 text-sm">
            {signups.slice(0, 20).map((s) => <li key={s.email + s.createdAt}>{s.email}{s.name ? ` · ${s.name}` : ""}</li>)}
          </ul>
        )}
      </section>
      {rows.length === 0 ? (
        <p className="mt-6 text-muted">No feedback yet.</p>
      ) : (
        <ul className="mt-6 max-w-2xl space-y-4">
          {rows.map((row) => (
            <li key={row.id} className="rounded-3xl border border-line bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-medium">{row.name}{row.email ? <span className="ml-2 text-sm font-normal text-muted">{row.email}</span> : null}</p>
                {row.rating > 0 ? <Stars value={row.rating} /> : null}
              </div>
              <p className="mt-1 text-sm text-muted">
                {[row.eventType, row.eventDate, row.recommend ? `Recommend: ${row.recommend}` : "", formatDate(row.createdAt)].filter(Boolean).join(" · ")}
              </p>
              {row.loved ? <p className="mt-3 text-sm leading-6"><span className="font-medium">Loved:</span> {row.loved}</p> : null}
              {row.improve ? <p className="mt-2 text-sm leading-6"><span className="font-medium">Improve:</span> {row.improve}</p> : null}
              {row.photos.length > 0 ? (
                <div className="mt-3 flex gap-2">
                  {row.photos.map((src) => (
                    <Image key={src} src={src} alt="" width={80} height={80} unoptimized className="size-20 rounded-xl object-cover" />
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export const metadata = { title: "Client feedback", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={<p className="px-5 text-muted">Loading…</p>}>
      <FeedbackScreen />
    </Suspense>
  );
}
