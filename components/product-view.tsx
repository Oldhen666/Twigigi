import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import QRCode from "qrcode";
import { getPublicProduct, requireLiveTwig } from "@/lib/catalog";
import { BalloonFrame, BalloonHero } from "@/components/balloon-demo";
import { ImageCarousel } from "@/components/image-carousel";
import { BuyPicker } from "@/components/buy-picker";
import { AddToCart, CartLink } from "@/components/add-to-cart";
import { CopyLink, ShareBar } from "@/components/share-bar";
import { Stage } from "@/components/stage";
import { ViewTracker } from "@/components/view-tracker";
import { Logo } from "@/components/logo";
import { BackButton } from "@/components/back-button";
import { PayMethods } from "@/components/pay-methods";
import { ReportListing } from "@/components/report-listing";
import { RichDescription } from "@/components/rich-description";
import { Stars } from "@/components/stars";
import { toggleLikeAction, toggleSaved } from "@/lib/actions";
import { twigigiFileHeld } from "@/lib/copyright";
import { getCurrentUser } from "@/lib/auth";
import { findUserById, getProductById, isFavorite, isGuestLiked, isLiked, likeCount, listProductReviews, readQuoteTwigSettings, soldCount } from "@/lib/db";
import { SellerIdentityForProduct, sellerImageFor } from "@/components/seller-identity";
import { digitalPayMethods, isCashMethod } from "@/lib/payments";
import { collectsPersonalization } from "@/lib/personalization";
import { readVisitor } from "@/lib/visitor";
import { categoryHref, categoryLabel, resolveCategory } from "@/lib/categories";
import { appUrl, ctaCopy, formatDate, fulfillmentOptions, productUrl, videoEmbed, withSrc } from "@/lib/format";
import { jsonLdScript, priceAmount, priceCurrency, productJsonLd, serviceJsonLd, startingPriceCents } from "@/lib/listing-meta";
import { listingPrice } from "@/lib/quote-price";
import { hasSalePrice, salePercent } from "@/lib/sale-price";
import { sellerPath } from "@/lib/seller-route";
import { storedUpload } from "@/lib/uploads";
import { parseLang, pick, ui, withLang } from "@/lib/i18n";
import { LangToggle } from "@/components/lang-toggle";
import { formatMoney } from "@/lib/format";

export async function ProductView({
  params,
  searchParams,
}: {
  params: Promise<{ username: string; product: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { username, product: slug } = await params;
  const query = searchParams ? await searchParams : {};
  const lang = parseLang(typeof query.lang === "string" ? query.lang : null);
  const t = ui(lang);
  const segment = sellerPath(username, `/${slug}`);
  if (!segment) notFound();
  const product = await requireLiveTwig(await getPublicProduct(segment, slug));
  if (!product) notFound();
  const account = await getCurrentUser();
  const saved = account ? isFavorite(account.id, product.id) : false;
  const visitor = account ? "" : await readVisitor();
  const liked = account ? isLiked(account.id, product.id) : visitor ? isGuestLiked(visitor, product.id) : false;
  const likes = likeCount(product.id);
  const sold = product.cta === "quote" ? null : soldCount(product.id);
  const reviews = listProductReviews(product.id);
  const reviewAverage = reviews.length ? reviews.reduce((sum, review) => sum + review.overall, 0) / reviews.length : null;
  const fileSeller = product.cta === "file" ? findUserById(product.userId) : null;
  const fileHeld = product.cta === "file" && twigigiFileHeld(product, fileSeller);
  const fileMethods = product.cta === "file" ? digitalPayMethods({ paypalEmail: getProductById(product.id)?.paypalEmail ?? "", stripeReady: Boolean(fileSeller?.stripeChargesEnabled) }) : [];
  const ownTwig = account?.publicId === product.publicId;

  const canonical = productUrl(product.username, product.slug);
  const qr = (await QRCode.toString(withSrc(canonical, "qr"), {
    type: "svg",
    margin: 1,
    color: { dark: "#1b4332", light: "#fffdf8" },
  })).replace(/<\?xml.*?\?>/, "");
  const options = fulfillmentOptions(product);
  const cta = ctaCopy(product.cta);
  const { accent } = sellerImageFor(product);
  const title = pick(lang, product.title, product.titleEs);
  const buyLabel = product.cta === "buy" ? pick(lang, product.buttonLabel || cta.label, product.buttonLabelEs)
    : product.cta === "quote" ? t.getQuote : product.cta === "contact" ? t.contact : cta.label;
  const showOptions = (product.cta === "buy" || product.cta === "file") && product.hasOptions && product.options.length > 0 && product.priceCents != null;
  const soldOut = (product.cta === "buy" || product.cta === "file") && product.quantityAvailable === 0;
  const personalized = product.cta === "buy" && collectsPersonalization(product.personalization);
  const category = categoryLabel(product.categoryKind, product.categoryGroup, product.category);
  const categoryLink = resolveCategory(product.categoryKind, product.categoryGroup, product.category, true);
  const quoteProfile = product.cta === "quote" ? readQuoteTwigSettings(product.id) : null;
  const listedName = quoteProfile && !quoteProfile.profileSkipped && quoteProfile.businessName.trim() ? quoteProfile.businessName.trim() : product.displayName;
  const embed = videoEmbed(product.videoUrl);
  const balloonDemo = product.slug === "balloon-garland";
  const image = product.images[0] ? `${appUrl()}${product.images[0]}` : undefined;
  const catalogProduct = product.cta === "buy" || product.cta === "file";
  const onSale = catalogProduct && hasSalePrice(product.priceCents, product.salePriceCents ?? null);
  const startCents = catalogProduct ? startingPriceCents(product) : null;
  const depositBasisCents = product.salePriceCents ?? product.priceCents ?? startCents;
  const depositHint = product.cta === "buy" && product.pickupDepositCents > 0 && product.paymentMethods.some((id) => isCashMethod(id)) && depositBasisCents != null && depositBasisCents > product.pickupDepositCents
    ? `${formatMoney(product.pickupDepositCents, product.currency)} deposit to book your pickup time + ${formatMoney(depositBasisCents - product.pickupDepositCents, product.currency)} cash at pickup`
    : "";
  const jsonLd = product.cta === "quote"
    ? serviceJsonLd({ ...product, providerName: listedName }, canonical)
    : productJsonLd({ ...product, category }, canonical);

  return (
    <Stage>
      <div className="px-4 pt-3 sm:px-0">
        <BackButton />
      </div>
      <BalloonFrame active={balloonDemo}>
      <article className="mt-2 bg-card shadow-[0_0_70px_rgba(28,25,21,0.28),0_24px_50px_rgba(28,25,21,0.16)] sm:rounded-[28px]">
        <header className="flex items-center justify-between px-4 py-3">
          <Logo />
          <div className="flex items-center gap-2">
            <LangToggle path={`/${product.username}/${product.slug}`} lang={lang} />
            {product.cta === "buy" ? <CartLink publicId={product.publicId} username={product.username} /> : null}
            <CopyLink url={canonical} />
            <Link href="/" aria-label="Close" className="grid size-8 place-items-center rounded-full text-ink hover:bg-paper-deep">
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </Link>
          </div>
        </header>
        {balloonDemo ? <BalloonHero /> : product.images.length > 0 ? (
          <ImageCarousel
            nextImage
            aspectClass="aspect-[4/3] sm:aspect-square"
            images={product.images.map((src, index) => ({
              src,
              alt: `${product.title}, photo ${index + 1}`,
              unoptimized: storedUpload(src),
            }))}
          />
        ) : null}
        <div className="px-5 pt-4">
          <SellerIdentityForProduct product={product} name={listedName} lang={lang} />
          <h1 className="mt-4 font-serif text-4xl leading-tight">{title}</h1>
          {product.demo ? <p className="mt-2 text-sm text-muted">Demo</p> : null}
          {categoryLink ? (
            <p className="mt-2 text-sm text-muted">
              <Link href={categoryHref(categoryLink.kind)} className="underline-offset-2 hover:underline">
                {categoryLink.kind === "service" ? "Service" : "Product"}
              </Link>
              {" · "}
              <Link href={categoryHref(categoryLink.kind, categoryLink.groupId)} className="underline-offset-2 hover:underline">
                {categoryLink.groupLabel}
              </Link>
              {categoryLink.itemLabel ? (
                <>
                  {" · "}
                  <Link href={categoryHref(categoryLink.kind, categoryLink.groupId, categoryLink.itemId)} className="underline-offset-2 hover:underline">
                    {categoryLink.itemLabel}
                  </Link>
                </>
              ) : null}
            </p>
          ) : category ? (
            <p className="mt-2 text-sm text-muted">{category}</p>
          ) : null}
          {product.brand ? (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">Brand</p>
              <p className="mt-1 text-sm">{product.brand}</p>
            </div>
          ) : null}
          {showOptions && startCents != null ? (
            <p className="mt-2 font-serif text-3xl text-forest" style={accent ? { color: accent } : undefined}>
              {listingPrice(product)}
            </p>
          ) : null}
          {showOptions && depositHint ? <p className="mt-2 text-sm font-medium text-forest">{depositHint}</p> : null}
          {showOptions ? (
            <BuyPicker
              username={product.username}
              slug={product.slug}
              currency={product.currency}
              priceCents={product.priceCents ?? 0}
              salePriceCents={product.salePriceCents ?? null}
              buttonLabel={buyLabel}
              options={product.options}
              variants={product.variants}
              samePrice={product.samePrice}
              quantityAvailable={product.quantityAvailable}
              cartPublicId={product.cta === "buy" && !personalized ? product.publicId : ""}
              productId={product.id}
              held={fileHeld}
              accent={accent}
              note={personalized ? "Add personalization on the next page." : [product.pickupLeadHours > 0 ? t.orderAhead(product.pickupLeadHours) : "", pick(lang, product.pickupNote, product.pickupNoteEs).trim()].filter(Boolean).join(" ")}
            >
              {options.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {options.map((option) => (
                    <li key={option.id} className="rounded-full bg-moss px-3 py-1 text-sm text-forest">
                      {option.label}
                    </li>
                  ))}
                </ul>
              ) : null}
              <ProductMarks productId={product.id} path={`/${product.username}/${product.slug}`} signedIn={Boolean(account)} ownTwig={ownTwig} saved={saved} liked={liked} likes={likes} sold={sold} soldLabel={t.sold} />
              {product.cta === "file" ? <PayMethods methods={fileMethods} cardPaymentUrl="" /> : product.cta === "buy" ? <PayMethods methods={product.paymentMethods} cardPaymentUrl="" /> : null}
            </BuyPicker>
          ) : (
            <>
              {onSale ? (
                <p className="mt-2 flex flex-wrap items-baseline gap-3">
                  <span className="font-serif text-3xl text-danger">{listingPrice(product)}</span>
                  <span className="text-lg text-muted line-through decoration-red-600 decoration-2">{listingPrice({ ...product, salePriceCents: null })}</span>
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-sm font-medium text-danger">
                    Save {salePercent(product.priceCents, product.salePriceCents ?? null)}%
                  </span>
                </p>
              ) : (
                <p className="mt-2 font-serif text-3xl text-forest" style={accent ? { color: accent } : undefined}>
                  {listingPrice(product)}
                </p>
              )}
              {depositHint ? <p className="mt-2 text-sm font-medium text-forest">{depositHint}</p> : null}
              {product.cta === "file" ? (
                <p className="mt-2 text-sm text-muted">Pay the seller with PayPal or a card. The file is emailed as soon as the payment is confirmed.</p>
              ) : null}
              {options.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {options.map((option) => (
                    <li key={option.id} className="rounded-full bg-moss px-3 py-1 text-sm text-forest">
                      {option.label}
                    </li>
                  ))}
                </ul>
              ) : null}
              <ProductMarks productId={product.id} path={`/${product.username}/${product.slug}`} signedIn={Boolean(account)} ownTwig={ownTwig} saved={saved} liked={liked} likes={likes} sold={sold} soldLabel={t.sold} />
              {product.cta === "file" ? <PayMethods methods={fileMethods} cardPaymentUrl="" /> : product.cta === "buy" ? <PayMethods methods={product.paymentMethods} cardPaymentUrl="" /> : null}
            </>
          )}
        </div>
        {showOptions ? null : (
        <div className="sticky bottom-0 z-10 mt-4 border-t border-line bg-card/95 px-4 py-3 backdrop-blur">
          {soldOut ? (
            <span className="flex h-14 items-center justify-center rounded-2xl bg-paper-deep text-lg text-muted">Sold out</span>
          ) : fileHeld ? (
            <span className="flex h-14 items-center justify-center rounded-2xl bg-paper-deep text-lg text-muted">This file is not available</span>
          ) : product.cta === "buy" && personalized && product.priceCents != null ? (
            <>
              <Link href={withLang(`/${product.username}/${product.slug}/buy`, lang)} style={accent ? { background: accent } : undefined} className="flex h-14 items-center justify-center rounded-2xl bg-forest text-lg text-card">
                {buyLabel}
              </Link>
              <p className="mt-2 text-center text-sm text-muted">Add personalization on the next page.</p>
            </>
          ) : product.cta === "buy" && product.priceCents != null ? (
            <div className="space-y-2">
              <AddToCart
                publicId={product.publicId}
                username={product.username}
                productId={product.id}
                cap={product.quantityAvailable == null ? 20 : Math.min(20, product.quantityAvailable)}
                label="Add to cart"
                tone="ghost"
              />
              <Link href={withLang(`/${product.username}/${product.slug}/buy`, lang)} style={accent ? { background: accent } : undefined} className="flex h-14 items-center justify-center rounded-2xl bg-forest text-lg text-card">
                {buyLabel}
              </Link>
            </div>
          ) : (
            <Link href={withLang(`/${product.username}/${product.slug}/${cta.href}`, lang)} style={accent ? { background: accent } : undefined} className="flex h-14 items-center justify-center rounded-2xl bg-forest text-lg text-card">
              {buyLabel}
            </Link>
          )}
        </div>
        )}
        <div className="space-y-5 px-5 py-5">
          <RichDescription text={pick(lang, product.description, product.descriptionEs)} />
          {product.addons.length > 0 ? (
            <section>
              <h2 className="font-serif text-2xl">{t.addOns}</h2>
              <ul className="mt-3 space-y-2">
                {product.addons.map((addon) => (
                  <li key={addon.id} className="flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3 text-sm">
                    <span className="font-medium">{pick(lang, addon.label, addon.labelEs)}</span>
                    <span className="text-muted">+{formatMoney(addon.priceCents, product.currency)}{addon.perEach ? ` ${t.each}` : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {reviews.length > 0 && reviewAverage != null ? (
            <section>
              <div className="flex items-start justify-between gap-4">
                <h2 className="font-serif text-2xl">Reviews</h2>
                <div className="pt-1 text-right">
                  <p className="flex items-center justify-end gap-1.5 text-sm text-forest">
                    <Stars value={reviewAverage} />
                    <span className="font-medium text-ink">{reviewAverage.toFixed(1)}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted">Reviewed by {reviews.length} {reviews.length === 1 ? "person" : "people"}</p>
                </div>
              </div>
              <ul className="mt-4 space-y-4">
                {reviews.map((review) => (
                  <li key={review.id} className="border-t border-line pt-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-medium">{review.displayName}</p>
                      <Stars value={review.overall} />
                    </div>
                    {review.body ? <p className="mt-1 text-sm leading-6">{review.body}</p> : null}
                    {review.images.length > 0 ? (
                      <div className="mt-2 flex gap-2">
                        {review.images.map((src) => (
                          <Image key={src} src={src} alt="" width={72} height={72} unoptimized={storedUpload(src)} className="h-[72px] w-[72px] rounded-xl object-cover" />
                        ))}
                      </div>
                    ) : null}
                    <p className="mt-1 text-xs text-muted">{formatDate(review.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {embed ? (
            <div className="relative aspect-video overflow-hidden rounded-2xl bg-paper-deep">
              <iframe src={embed} title={`${product.title} video`} className="absolute inset-0 h-full w-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
            </div>
          ) : product.videoUrl ? (
            <a href={product.videoUrl} className="text-sm text-forest" target="_blank" rel="noreferrer">
              Watch the video
            </a>
          ) : null}
          {(product.cta === "quote" || product.cta === "contact") && (product.contactPhone || product.contactEmail) ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">Contact</p>
              <p className="mt-1 text-sm">
                {product.contactPhone ? <a className="text-forest" href={`tel:${product.contactPhone}`}>{product.contactPhone}</a> : null}
                {product.contactPhone && product.contactEmail ? " · " : null}
                {product.contactEmail ? <a className="text-forest" href={`mailto:${product.contactEmail}`}>{product.contactEmail}</a> : null}
              </p>
            </div>
          ) : null}
          <div id="share" className="space-y-4">
            <h2 className="font-serif text-2xl">{t.share}</h2>
            <ShareBar url={canonical} title={product.title} image={image} qr={qr} />
          </div>
          <footer className="border-t border-line pt-4 text-center">
            <p className="text-sm text-muted">
              {t.poweredBy} ·{" "}
              <Link href="/start" className="font-medium text-forest underline-offset-2 hover:underline">{t.createYourPage}</Link>
            </p>
            <ReportListing productId={product.id} path={`/${product.username}/${product.slug}`} title={product.title} defaultName={account?.displayName ?? ""} defaultEmail={account?.email ?? ""} />
          </footer>
        </div>
      </article>
      </BalloonFrame>
      <ViewTracker productId={product.id} />
      {catalogProduct ? <meta property="og:type" content="product" /> : null}
      {startCents != null ? <meta property="product:price:amount" content={priceAmount(startCents)} /> : null}
      {startCents != null ? <meta property="product:price:currency" content={priceCurrency(product.currency)} /> : null}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd) }} />
    </Stage>
  );
}

function ProductMarks({
  productId,
  path,
  signedIn,
  ownTwig,
  saved,
  liked,
  likes,
  sold,
  soldLabel,
}: {
  productId: string;
  path: string;
  signedIn: boolean;
  ownTwig: boolean;
  saved: boolean;
  liked: boolean;
  likes: number;
  sold: number | null;
  soldLabel: string;
}) {
  const login = `/login?next=${encodeURIComponent(path)}`;
  return (
    <div className="mt-3 flex items-center gap-4">
      {ownTwig ? (
        <span className="inline-flex h-6 items-center gap-1.5 text-muted">
          <HeartIcon filled={false} />
          {likes > 0 ? <span className="text-sm leading-none text-ink">{likes}</span> : null}
        </span>
      ) : (
        <form action={toggleLikeAction} className="flex items-center">
          <input type="hidden" name="productId" value={productId} />
          <input type="hidden" name="next" value={path} />
          <button aria-label={liked ? "Unlike" : "Like"} className={`inline-flex h-6 items-center gap-1.5 bg-transparent p-0 leading-none ${liked ? "text-forest" : "text-muted"}`}>
            <HeartIcon filled={liked} />
            {likes > 0 ? <span className="text-sm leading-none text-ink">{likes}</span> : null}
          </button>
        </form>
      )}
      {sold == null || sold === 0 ? null : <span className="inline-flex h-6 items-center text-sm leading-none text-ink">{sold} {soldLabel}</span>}
      {ownTwig ? null : signedIn ? (
        <form action={toggleSaved} className="flex items-center">
          <input type="hidden" name="productId" value={productId} />
          <input type="hidden" name="next" value={path} />
          <button aria-label={saved ? "Saved" : "Save"} className={`inline-flex h-6 items-center bg-transparent p-0 leading-none ${saved ? "text-forest" : "text-muted"}`}>
            <BookmarkIcon filled={saved} />
          </button>
        </form>
      ) : (
        <Link href={login} aria-label="Save" className="inline-flex h-6 items-center text-muted">
          <BookmarkIcon filled={false} />
        </Link>
      )}
    </div>
  );
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden className="block">
      <path
        d="M12 20.5 10.6 19.2C5.4 14.5 2 11.6 2 8.1 2 5.2 4.2 3 7.1 3c1.7 0 3.3.8 4.9 2.3C13.6 3.8 15.2 3 16.9 3 19.8 3 22 5.2 22 8.1c0 3.5-3.4 6.4-8.6 11.1L12 20.5Z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden className="block">
      <path
        d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-3.4L6 21V4.5a1 1 0 0 1 1-1Z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
