import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { placeOrder } from "@/lib/actions";
import { twigigiFileHeld } from "@/lib/copyright";
import { getCurrentUser } from "@/lib/auth";
import { getPublicProduct, listedParams, requireLiveTwig } from "@/lib/catalog";
import { activePlanQuote } from "@/lib/digital-plans";
import { findUserById, getProductById, readDigitalSubscription } from "@/lib/db";
import { digitalPayMethods } from "@/lib/payments";
import { sellerPath } from "@/lib/seller-route";
import { CheckoutForm } from "@/components/checkout-form";
import { ProductFallback, Stage } from "@/components/stage";
import { formatMoney, fulfillmentOptions } from "@/lib/format";
import { resolveSelection } from "@/lib/variants";
import { parseLang, pick, ui } from "@/lib/i18n";
import { LangToggle } from "@/components/lang-toggle";
import { SellerIdentityForProduct } from "@/components/seller-identity";
import { effectivePriceCents, hasSalePrice } from "@/lib/sale-price";

export function generateStaticParams() {
  return listedParams((cta) => cta === "buy" || cta === "file");
}

export async function generateMetadata({ params }: { params: Promise<{ username: string; product: string }> }) {
  const { username, product } = await params;
  const segment = sellerPath(username, `/${product}/buy`);
  const item = segment ? await requireLiveTwig(await getPublicProduct(segment, product)) : null;
  return { title: item ? (item.cta === "file" ? `Get ${item.title}` : `Buy ${item.title}`) : "Buy", robots: { index: false, follow: false } };
}

async function CanceledNote({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  if (params.canceled !== "1") return null;
  return <p className="mx-auto max-w-[440px] px-5 pt-4 text-sm text-clay">Payment canceled. Your card was not charged.</p>;
}

async function BuyDetails({
  params,
  searchParams,
}: {
  params: Promise<{ username: string; product: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { username, product: slug } = await params;
  const query = await searchParams;
  const segment = sellerPath(username, `/${slug}/buy`);
  const product = segment ? await requireLiveTwig(await getPublicProduct(segment, slug)) : null;
  if (!product || (product.cta !== "buy" && product.cta !== "file") || product.priceCents == null) notFound();
  const lang = parseLang(typeof query.lang === "string" ? query.lang : null);
  const variantKey = typeof query.v === "string" ? query.v : "";
  const selection = resolveSelection(product, variantKey);
  const originalSelection = resolveSelection({ ...product, salePriceCents: null }, variantKey);
  const missingOption = product.hasOptions && product.options.length > 0 && !selection;
  const unit = selection?.priceCents ?? effectivePriceCents(product.priceCents, product.salePriceCents ?? null) ?? product.priceCents;
  const originalUnit = originalSelection?.priceCents ?? product.priceCents;
  const onSale = hasSalePrice(product.priceCents, product.salePriceCents ?? null) && originalUnit > unit;
  const requested = Number(typeof query.qty === "string" ? query.qty : "1");
  const cap = product.quantityAvailable == null ? 20 : Math.min(20, product.quantityAvailable);
  const initialQuantity = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), Math.max(cap, 1)) : 1;
  const account = await getCurrentUser();
  const fileSeller = findUserById(product.userId);
  if (product.cta === "file" && twigigiFileHeld(product, fileSeller)) {
    return (
      <Stage>
        <div className="bg-card px-5 py-6 sm:rounded-[28px]">
          <Link href={`/${product.username}/${product.slug}`} className="text-sm text-muted">← {product.title}</Link>
          <h1 className="mt-3 font-serif text-4xl">This file is not available</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Twigigi is not offering this file. This does not delete a file hosted outside Twigigi, or a copy already downloaded.</p>
        </div>
      </Stage>
    );
  }
  const fileMethods = product.cta === "file"
    ? digitalPayMethods({ paypalEmail: getProductById(product.id)?.paypalEmail ?? "", stripeReady: Boolean(fileSeller?.stripeChargesEnabled) })
    : product.paymentMethods;
  return (
    <Stage>
      <div className="bg-card px-5 py-6 sm:rounded-[28px] sm:shadow-[0_24px_80px_rgba(70,48,16,0.08)]">
        <div className="flex items-center justify-between gap-3">
          <Link href={`/${product.username}/${product.slug}${lang === "es" ? "?lang=es" : ""}`} className="text-sm text-muted">
            ← {pick(lang, product.title, product.titleEs)}
          </Link>
          <LangToggle path={`/${product.username}/${product.slug}/buy`} lang={lang} />
        </div>
        <div className="mt-4"><SellerIdentityForProduct product={product} lang={lang} /></div>
        <h1 className="mt-4 font-serif text-4xl">{product.cta === "file" ? product.buttonLabel || "Get the file" : pick(lang, product.buttonLabel || ui(lang).order, product.buttonLabelEs)}</h1>
        {selection?.label ? <p className="mt-2 text-muted">{selection.label}</p> : null}
        {onSale ? (
          <p className="mt-2 flex flex-wrap items-baseline gap-3">
            <span className="font-serif text-2xl text-danger">{formatMoney(unit, product.currency)}</span>
            <span className="text-base text-muted line-through decoration-red-600 decoration-2">{formatMoney(originalUnit, product.currency)}</span>
          </p>
        ) : (
          <p className="mt-2 font-serif text-2xl text-forest">{formatMoney(unit, product.currency)}</p>
        )}
        {product.cta === "buy" && product.personalization.enabled && product.personalization.fields.length > 0 ? <p className="mt-2 text-sm text-muted">Add your personalization before payment.</p> : null}
        {product.quantityAvailable === 0 ? (
          <p className="mt-6 rounded-xl bg-paper-deep px-3 py-2 text-sm text-muted">This product is sold out.</p>
        ) : missingOption || (selection && !selection.available) ? (
          <p className="mt-6 text-sm text-muted">
            <Link href={`/${product.username}/${product.slug}`} className="text-forest">
              Choose an available option
            </Link>{" "}
            on the Twig.
          </p>
        ) : (
          <div className="mt-6">
            <CheckoutForm
              mode={product.cta}
              action={placeOrder}
              productId={product.id}
              currency={product.currency}
              priceCents={unit}
              options={fulfillmentOptions(product)}
              variantKey={product.hasOptions ? variantKey : ""}
              variantLabel={selection?.label ?? ""}
              requireName={product.requireName}
              requirePhone={product.requirePhone}
              initialQuantity={initialQuantity}
              maxQuantity={Math.max(cap, 1)}
              defaultName={account?.displayName ?? ""}
              defaultEmail={account?.email ?? ""}
              buyerUpload={product.cta === "buy" && product.customProduct && product.buyerUpload}
              personalization={product.cta === "buy" ? product.personalization : null}
              addons={product.cta === "buy" ? product.addons : []}
              lang={lang}
              fileFeeBps={product.cta === "file" ? activePlanQuote(readDigitalSubscription(product.userId))?.feeBps ?? 0 : 0}
              pickupDepositCents={product.cta === "buy" ? product.pickupDepositCents : 0}
              allowCardDeposit={product.allowCardDeposit}
              payments={{
                methods: fileMethods,
                cardPaymentUrl: product.cta === "file" ? "" : product.cardPaymentUrl,
                interacEmail: product.interacEmail,
                interacQuestion: product.interacQuestion,
                interacPassword: product.interacPassword,
                venmoUsername: product.venmoUsername,
                paypalMe: product.cta === "file" ? "" : product.paypalMe,
                stripeReady: product.cta === "buy" && Boolean(fileSeller?.stripeChargesEnabled),
              }}
            />
          </div>
        )}
      </div>
    </Stage>
  );
}

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ username: string; product: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <>
      <Suspense fallback={null}>
        <CanceledNote searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<ProductFallback />}>
        <BuyDetails params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
