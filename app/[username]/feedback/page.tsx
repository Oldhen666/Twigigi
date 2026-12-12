import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FeedbackForm } from "@/components/feedback-form";
import { LangToggle } from "@/components/lang-toggle";
import { Logo } from "@/components/logo";
import { findUserById, findUserByUsername } from "@/lib/db";
import { parseLang, pick, ui } from "@/lib/i18n";
import { sellerPath } from "@/lib/seller-route";

async function FeedbackPage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { username } = await params;
  const query = await searchParams;
  const segment = sellerPath(username, "/feedback");
  if (!segment) notFound();
  const sellerId = findUserByUsername(segment);
  const seller = sellerId ? findUserById(sellerId) : null;
  if (!seller) notFound();
  const lang = parseLang(typeof query.lang === "string" ? query.lang : null);
  const t = ui(lang);
  const hub = seller.hub;
  return (
    <main className="min-h-screen" style={hub.background ? { background: hub.background } : undefined}>
      <div className="mx-auto w-full max-w-xl px-5 py-8">
        <div className="flex items-center justify-between">
          <Logo />
          <LangToggle path={`/${segment}/feedback`} lang={lang} />
        </div>
        <div className="mt-8 rounded-[28px] border border-line bg-card px-5 py-6 shadow-[0_24px_80px_rgba(70,48,16,0.08)] sm:px-7">
          <Link href={`/${segment}${lang === "es" ? "?lang=es" : ""}`} className="text-sm text-muted">← {seller.displayName}</Link>
          <h1 className="mt-3 font-serif text-4xl">{t.yourFeedback}</h1>
          <p className="mt-2 text-muted">{pick(lang, seller.bio, hub.bioEs)}</p>
          <div className="mt-6">
            <FeedbackForm sellerId={seller.id} lang={lang} accent={hub.accent} />
          </div>
        </div>
      </div>
    </main>
  );
}

export default function Page(props: {
  params: Promise<{ username: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<p className="px-5 py-8 text-muted">Loading…</p>}>
      <FeedbackPage {...props} />
    </Suspense>
  );
}
