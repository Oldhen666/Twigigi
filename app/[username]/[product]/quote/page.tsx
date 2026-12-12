import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requestQuote } from "@/lib/actions";
import { getPublicProduct, listedParams, requireLiveTwig } from "@/lib/catalog";
import { sellerPath } from "@/lib/seller-route";
import { CheckoutForm } from "@/components/checkout-form";
import { ProductFallback, Stage } from "@/components/stage";
import { listingPrice } from "@/lib/quote-price";
import { parseLang, pick, ui } from "@/lib/i18n";
import { LangToggle } from "@/components/lang-toggle";
import { SellerIdentityForProduct } from "@/components/seller-identity";

export function generateStaticParams() {
  return listedParams((cta) => cta === "quote");
}

export async function generateMetadata({ params }: { params: Promise<{ username: string; product: string }> }) {
  const { username, product } = await params;
  const segment = sellerPath(username, `/${product}/quote`);
  const item = segment ? await requireLiveTwig(await getPublicProduct(segment, product)) : null;
  return { title: item ? `Quote for ${item.title}` : "Get a quote", robots: { index: false, follow: false } };
}

async function QuoteDetails({ params, searchParams }: { params: Promise<{ username: string; product: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { username, product: slug } = await params;
  const query = await searchParams;
  const lang = parseLang(typeof query.lang === "string" ? query.lang : null);
  const segment = sellerPath(username, `/${slug}/quote`);
  const product = segment ? await requireLiveTwig(await getPublicProduct(segment, slug)) : null;
  if (!product || product.cta !== "quote") notFound();
  return (
    <Stage>
      <div className="bg-card px-5 py-6 sm:rounded-[28px] sm:shadow-[0_24px_80px_rgba(70,48,16,0.08)]">
        <div className="flex items-center justify-between gap-3">
          <Link href={`/${product.username}/${product.slug}${lang === "es" ? "?lang=es" : ""}`} className="text-sm text-muted">
            ← {pick(lang, product.title, product.titleEs)}
          </Link>
          <LangToggle path={`/${product.username}/${product.slug}/quote`} lang={lang} />
        </div>
        <div className="mt-4"><SellerIdentityForProduct product={product} lang={lang} /></div>
        <h1 className="mt-4 font-serif text-4xl">{ui(lang).getQuote}</h1>
        {product.descriptionEs && lang === "es" ? <p className="mt-2 text-sm leading-6 text-muted">{product.descriptionEs}</p> : null}
        <p className="mt-2 text-forest">{listingPrice(product)}</p>
        {product.brand ? (
          <>
            <p className="mt-4 text-xs font-medium uppercase tracking-[0.14em] text-muted">Service/product provider</p>
            <p className="mt-1 text-sm">{product.brand}</p>
          </>
        ) : null}
        <div className="mt-6">
          <CheckoutForm
            mode="quote"
            action={requestQuote}
            productId={product.id}
            currency={product.currency}
            priceCents={product.priceCents}
            options={[]}
            requireName={product.quoteForm?.askName ?? true}
            requirePhone={product.quoteForm?.askPhone ?? true}
            quoteForm={product.quoteForm}
            lang={lang}
          />
        </div>
      </div>
    </Stage>
  );
}

export default function Page({ params, searchParams }: { params: Promise<{ username: string; product: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<ProductFallback />}>
      <QuoteDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}
