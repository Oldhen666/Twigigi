import Link from "next/link";
import { Suspense } from "react";
import { HubSettingsForm } from "@/components/hub-settings-form";
import { requireSeller } from "@/lib/auth";

async function SettingsScreen({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSeller();
  const query = await searchParams;
  return (
    <main className="page-frame pb-16">
      <h1 className="mt-6 font-serif text-4xl">Settings</h1>
      {query.saved === "hub" ? <p className="mt-3 rounded-2xl bg-moss px-4 py-3 text-sm text-forest" role="status">Link page saved.</p> : null}
      {query.error === "avatar" ? <p className="mt-3 rounded-2xl bg-red-50 px-4 py-3 text-sm text-danger" role="alert">That logo image could not be saved. Use a JPG, PNG, or WebP under 5 MB.</p> : null}
      <p className="mt-2 text-sm text-muted">
        Your page:{" "}
        <Link href={`/${user.username}`} className="font-medium text-forest underline-offset-2 hover:underline">twigigi.com/{user.username}</Link>
        {" · "}
        <Link href={`/${user.username}?lang=es`} className="font-medium text-forest underline-offset-2 hover:underline">ES version</Link>
        {" · "}
        <Link href={`/${user.username}/feedback`} className="font-medium text-forest underline-offset-2 hover:underline">Feedback link</Link>
      </p>
      <div className="mt-6 max-w-2xl">
        <HubSettingsForm initial={user.hub} bio={user.bio} />
      </div>
      <div className="mt-8 max-w-xl space-y-3 text-sm">
        <Link href="/dashboard/feedback" className="block rounded-3xl border border-line bg-card px-4 py-4">
          <span className="font-medium">Client feedback</span>
          <span className="mt-1 block text-muted">Ratings, comments, photos, and email signups from your feedback link.</span>
        </Link>
        <Link href="/dashboard/payments?tab=receipts" className="block rounded-3xl border border-line bg-card px-4 py-4">
          <span className="font-medium">Pay Twigigi</span>
          <span className="mt-1 block text-muted">Saved card, renewal, unpaid balance, and bills.</span>
        </Link>
        <Link href="/dashboard/help" className="block rounded-3xl border border-line bg-card px-4 py-4">
          <span className="font-medium">Help</span>
          <span className="mt-1 block text-muted">How orders and payments work.</span>
        </Link>
      </div>
    </main>
  );
}

export const metadata = { title: "Settings", robots: { index: false, follow: false } };

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<p className="px-5 text-muted">Loading…</p>}>
      <SettingsScreen searchParams={searchParams} />
    </Suspense>
  );
}
