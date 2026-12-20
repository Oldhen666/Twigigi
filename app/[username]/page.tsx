import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { enterSellerAccount, toggleFollowSeller } from "@/lib/actions";
import { Logo } from "@/components/logo";
import { BackButton } from "@/components/back-button";
import { CopyText } from "@/components/copy-text";
import { QuoteProfileBlock } from "@/components/quote-profile";
import { SellerBio } from "@/components/seller-bio";
import { SellerListings } from "@/components/seller-listings";
import { SellerStore, type ShopListing, type ShopReview } from "@/components/seller-store";
import { Stars } from "@/components/stars";
import { listingStillPaid } from "@/lib/billing";
import { getCurrentUser, getImpersonation } from "@/lib/auth";
import { UsernameForm } from "@/components/username-form";
import { ProfileEditToggle } from "@/components/profile-edit-toggle";
import { filterLiveTwigs, getPublicSeller, staticProductParams } from "@/lib/catalog";
import { sellerPath } from "@/lib/seller-route";
import { findUserById, findUserByUsername, followerCount, isFollowing, listingLikes, listSellerReviews, sellerBusinessProfiles, sellerProducts, type ReviewRecord } from "@/lib/db";
import { addDays, ctaCopy, DEACTIVATION_GRACE_DAYS, formatBillingDate, formatDate, isTwigLive } from "@/lib/format";
import { jsonLdScript, sellerJsonLd } from "@/lib/listing-meta";
import { listingPrice } from "@/lib/quote-price";
import { readVisitor } from "@/lib/visitor";
import { PROVINCES } from "@/lib/places";
import type { BusinessProfile } from "@/lib/quote-followup-store";
import type { Product, PublicProduct } from "@/lib/types";
import { hubButtonClass, hubIsDark, socialUrl, type HubSettings } from "@/lib/hub";
import { parseLang, pick, ui, withLang, type Lang } from "@/lib/i18n";
import { LangToggle } from "@/components/lang-toggle";
import { SellerAvatar } from "@/components/seller-identity";

export function generateStaticParams() {
  const names = new Set(staticProductParams().map((item) => item.username));
  return [...names].map((username) => ({ username }));
}

async function SellerPage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { username } = await params;
  const query = await searchParams;
  const segment = sellerPath(username);
  if (!segment) notFound();
  const seller = await getPublicSeller(segment);
  if (!seller) notFound();
  const account = await getCurrentUser();
  const acting = Boolean(await getImpersonation());
  const owner = Boolean(account && account.publicId === seller.publicId);
  const staff = Boolean(account && (owner || account.role === "admin"));
  const preview = query.shop === "1" && staff;
  const manage = staff && !preview;
  const liveProducts = await filterLiveTwigs(seller.products);
  const products = account && owner && manage
    ? sellerProducts(account.id).filter((product) => product.status === "deactivated" || isTwigLive(product))
    : liveProducts;
  const pagePath = `/${seller.username}`;
  const sellerId = findUserByUsername(seller.username);
  const profile = sellerId ? findUserById(sellerId) : null;
  const followers = sellerId ? followerCount(sellerId) : 0;
  const following = Boolean(account && sellerId && isFollowing(account.id, sellerId));
  const businesses = sellerId
    ? sellerBusinessProfiles(sellerId, owner && manage ? null : liveProducts.filter((product) => product.cta === "quote").map((product) => product.id))
    : [];
  const place = sellerLocation((manage && owner ? products : liveProducts).map((product) => product.location));
  const listingLabel = products.length === 1 ? "1 listing" : `${products.length} listings`;
  const followerLabel = followers === 1 ? "1 follower" : `${followers} followers`;
  const reviewLabel = seller.ratingCount === 1 ? "1 review" : `${seller.ratingCount} reviews`;
  const shopReviews = sellerId ? listSellerReviews(sellerId) : [];
  const reviewAverage = shopReviews.length ? shopReviews.reduce((sum, review) => sum + review.overall, 0) / shopReviews.length : null;
  const liveReviewLabel = shopReviews.length === 1 ? "1 review" : `${shopReviews.length} reviews`;

  const lang = parseLang(typeof query.lang === "string" ? query.lang : null);
  if (!manage && query.view !== "shop") {
    return (
      <HubPage
        sellerName={seller.displayName}
        username={seller.username}
        place={place}
        bio={profile?.bio ?? ""}
        hub={profile?.hub ?? { accent: "", background: "", buttonStyle: "rounded", bioEs: "", avatarUrl: "", instagram: "", facebook: "", tiktok: "", links: [], showFeedback: true }}
        lang={lang}
        pagePath={pagePath}
        reviewAverage={reviewAverage}
        reviewCount={shopReviews.length}
        followers={followers}
        following={following}
        signedIn={Boolean(account)}
        owner={owner}
        products={liveProducts}
        businesses={businesses}
      />
    );
  }
  if (!manage) {
    const likerId = account && !owner ? account.id : "";
    const visitorId = account ? "" : await readVisitor();
    const likes = new Map(listingLikes(liveProducts.map((product) => product.id), likerId, visitorId).map((row) => [row.id, row]));
    const returnTo = preview ? `${pagePath}?shop=1` : pagePath;
    return (
      <ShopPage
        sellerName={seller.displayName}
        username={seller.username}
        place={place}
        bio={profile?.bio ?? ""}
        followers={followers}
        following={following}
        signedIn={Boolean(account)}
        owner={owner}
        preview={preview}
        pagePath={pagePath}
        returnTo={returnTo}
        reviewAverage={reviewAverage}
        reviewLabel={liveReviewLabel}
        businesses={businesses}
        avatarUrl={profile?.hub.avatarUrl ?? ""}
        accent={profile?.hub.accent ?? ""}
        listings={liveProducts.map((product) => shopListing(product, likes.get(product.id)))}
        reviews={shopReviews.map((review) => shopReview(review, seller.username, new Set(liveProducts.map((product) => product.slug))))}
      />
    );
  }

  if (!owner) {
    const catalog = sellerId ? sellerProducts(sellerId) : [];
    return (
      <StaffPage
        sellerName={seller.displayName}
        username={seller.username}
        email={profile?.email ?? ""}
        sellerUserId={sellerId ?? ""}
        suspended={Boolean(profile?.suspended)}
        pagePath={pagePath}
        products={catalog}
        reviewAverage={reviewAverage}
        reviews={shopReviews.map((review) => shopReview(review, seller.username, new Set(liveProducts.map((product) => product.slug))))}
      />
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1050px] px-5 py-6">
      <header className="flex items-center justify-between gap-3">
        <Logo />
        <p className="text-sm text-muted">Your tools</p>
      </header>
      <div className="mt-3">
        <BackButton href="/dashboard" />
      </div>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Shop profile</h1>
          <p className="mt-1 text-sm text-muted">Manage how customers see your shop.</p>
        </div>
        <Link href={`${pagePath}?shop=1`} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-white px-4 text-sm font-medium text-forest hover:border-forest focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest">
          View shop
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden><path d="M6 3.5H3.5v9h9V10M9.5 3h3.5v3.5M13 3L8.5 7.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </Link>
      </div>
      <section data-profile-card className="mt-6 rounded-2xl border border-line bg-card p-5 sm:p-6">
        <div className="flex gap-4">
          <span className="flex shrink-0 flex-col items-center gap-1">
            <SellerAvatar name={seller.displayName} username={seller.username} image={profile?.hub.avatarUrl || businesses.find((b) => b.logo)?.logo || ""} accent={profile?.hub.accent ?? ""} size={72} />
            {owner ? <Link href="/dashboard/settings" data-edit-only className="text-xs font-medium text-forest underline-offset-2 hover:underline">Change photo</Link> : null}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              {owner && account ? <UsernameForm username={account.username} next={pagePath} /> : <h1 className="text-xl font-semibold">{seller.username}</h1>}
              {owner ? <ProfileEditToggle /> : account ? (
                <form action={toggleFollowSeller}>
                  <input type="hidden" name="seller" value={seller.username} />
                  <input type="hidden" name="next" value={pagePath} />
                  <button className="inline-flex h-8 items-center rounded-full border border-line bg-white px-3 text-xs font-medium text-forest">
                    {following ? "Following" : "Follow"}
                  </button>
                </form>
              ) : (
                <Link href={`/login?next=${encodeURIComponent(pagePath)}`} className="inline-flex h-8 items-center rounded-full border border-line bg-white px-3 text-xs font-medium text-forest">
                  Follow
                </Link>
              )}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              {seller.ratingCount > 0 && seller.ratingAverage != null ? (
                <span className="inline-flex items-center gap-1">
                  <StarIcon />
                  <span className="font-medium text-ink">{seller.ratingAverage.toFixed(1)}</span>
                  <span>({reviewLabel})</span>
                </span>
              ) : (
                <span>New seller</span>
              )}
              {place ? <span>{place}</span> : null}
            </p>
            <p className="mt-1 text-sm text-muted">{listingLabel}{followers > 0 ? ` · ${followerLabel}` : ""}</p>
            
          </div>
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <h2 className="text-sm font-semibold">About your shop</h2>
          {owner ? (
            <>
              <p className="mt-1.5 text-sm leading-6 text-muted">{profile?.bio || "Tell customers what you make, where you are, and how ordering works."}</p>
              <span data-edit-only><SellerBio bio={profile?.bio ?? ""} next={pagePath} /></span>
            </>
          ) : profile?.bio ? <p className="mt-1.5 text-sm leading-6 text-muted">{profile.bio}</p> : null}
        </div>
        {businesses.length > 0 ? (
          <div className="mt-5 space-y-5 border-t border-line pt-5">
            {businesses.map((business) => (
              <QuoteProfileBlock key={business.id} name={business.name} bio={business.bio} logo={business.logo} photos={business.photos} />
            ))}
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="text-sm text-muted">twigigi.com/{seller.username}</span>
          <CopyText value={pagePath} label="Copy link" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-xs font-medium text-forest hover:border-forest focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest" />
        </div>
      </section>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Your listings</h2>
        <Link href="/dashboard/products/new" className="inline-flex h-9 items-center rounded-full bg-forest px-4 text-sm font-medium text-card hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest">+ Create listing</Link>
      </div>
      {products.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-line bg-card px-5 py-10 text-center">
          <svg className="mx-auto text-forest" width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="M4 7.5 12 12l8-4.5M12 12v9" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
          <p className="mt-3 font-medium">Your shop is ready to grow</p>
          <p className="mt-1 text-sm text-muted">Publish your first listing and start reaching customers.</p>
          <Link href="/dashboard/products/new" className="mt-4 inline-flex h-9 items-center rounded-full bg-forest px-4 text-sm font-medium text-card hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest">Create your first listing</Link>
        </div>
      ) : (
        <SellerListings
          username={seller.username}
          listings={products.map((product) => ({
            slug: product.slug,
            title: product.title,
            location: product.location,
            priceLabel: listingPrice(product),
            ctaLabel: ctaCopy(product.cta).label,
            ctaHref: ctaCopy(product.cta).href,
            image: product.images[0] ?? "",
            inactive: product.status === "deactivated",
            editHref: owner ? `/dashboard/products/${product.id}` : "",
            manage: owner ? manageListing(product, pagePath, acting) : undefined,
            categoryKind: product.categoryKind || (product.cta === "buy" || product.cta === "file" ? "product" : "service"),
            categoryGroup: product.categoryGroup,
            category: product.category,
            demo: product.demo,
          }))}
        />
      )}
    </main>
  );
}

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<p className="px-5 py-8 text-muted">Loading…</p>}>
      <SellerPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}


function HubPage(props: {
  sellerName: string; username: string; place: string; bio: string;
  hub: HubSettings; lang: Lang; pagePath: string; reviewAverage: number | null; reviewCount: number;
  followers: number; following: boolean; signedIn: boolean; owner: boolean;
  products: PublicProduct[]; businesses: BusinessProfile[];
}) {
  const { hub, lang } = props;
  const t = ui(lang);
  // Twigigi格局: page stays warm paper; the seller's hub background is only a
  // tinted band behind the identity header, never a full seller theme.
  const band = hub.background || "#e9efe4";
  const bandDark = hubIsDark(band);
  const accent = hub.accent || "#1b4332";
  const mark = hub.avatarUrl || props.businesses.find((b) => b.logo)?.logo || "";
  const btn = hubButtonClass(hub.buttonStyle);
  const socials = [
    { kind: "instagram" as const, label: "Instagram", url: socialUrl("instagram", hub.instagram) },
    { kind: "facebook" as const, label: "Facebook", url: socialUrl("facebook", hub.facebook) },
    { kind: "tiktok" as const, label: "TikTok", url: socialUrl("tiktok", hub.tiktok) },
  ].filter((s) => s.url);
  const ctaLabel = (product: PublicProduct) =>
    product.cta === "buy" ? pick(lang, product.buttonLabel || t.order, product.buttonLabelEs)
    : product.cta === "quote" ? t.getQuote
    : product.cta === "file" ? t.download : t.contact;
  const followButton = !props.owner ? (
    props.signedIn ? (
      <form action={toggleFollowSeller}>
        <input type="hidden" name="seller" value={props.username} />
        <input type="hidden" name="next" value={withLang(props.pagePath, lang)} />
        <button className="inline-flex h-10 items-center rounded-full px-5 text-sm font-medium text-white" style={{ background: accent }}>{props.following ? t.following : t.follow}</button>
      </form>
    ) : (
      <Link href={`/login?next=${encodeURIComponent(props.pagePath)}`} className="inline-flex h-10 items-center rounded-full px-5 text-sm font-medium text-white" style={{ background: accent }}>{t.follow}</Link>
    )
  ) : null;
  return (
    <main className="min-h-screen">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(sellerJsonLd({ name: props.sellerName, username: props.username, area: props.place })) }} />
      <div className="mx-auto w-full max-w-xl px-4 py-6 sm:px-5">
        <div className="flex items-center justify-between px-1">
          <Logo />
          <LangToggle path={props.pagePath} lang={lang} />
        </div>

        <section className="mt-5 overflow-hidden rounded-[28px] border border-line bg-card shadow-[0_18px_44px_rgba(28,25,21,0.10)]">
          <div className="px-6 pb-6 pt-8 text-center" style={{ background: band }}>
            {mark ? (
              <Image src={mark} alt="" width={88} height={88} unoptimized className="mx-auto size-[88px] rounded-full object-cover ring-4 ring-white/70" />
            ) : (
              <span className="mx-auto grid size-[88px] place-items-center rounded-full font-serif text-4xl text-white ring-4 ring-white/70" style={{ background: accent }} aria-hidden>
                {props.sellerName.trim().charAt(0).toUpperCase() || "T"}
              </span>
            )}
            <h1 className={`mt-4 font-serif text-4xl leading-tight ${bandDark ? "text-white" : "text-ink"}`}>{props.sellerName}</h1>
            <p className={`mt-1 text-sm ${bandDark ? "text-white/75" : "text-muted"}`}>@{props.username}{props.place ? ` · ${props.place}` : ""}</p>
            {props.bio || hub.bioEs ? <p className={`mx-auto mt-3 max-w-md text-base leading-7 ${bandDark ? "text-white/90" : "text-ink"}`}>{pick(lang, props.bio, hub.bioEs)}</p> : null}
            {props.reviewCount > 0 && props.reviewAverage != null || props.followers > 0 ? (
              <p className={`mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm ${bandDark ? "text-white/75" : "text-muted"}`}>
                {props.reviewCount > 0 && props.reviewAverage != null ? (
                  <span className="inline-flex items-center gap-1.5"><Stars value={props.reviewAverage} /><span className="font-medium">{props.reviewAverage.toFixed(1)}</span><span>({props.reviewCount} {props.reviewCount === 1 ? t.review : t.reviewsPlural})</span></span>
                ) : null}
                {props.followers > 0 ? <span>{props.followers} {props.followers === 1 ? t.follower : t.followers}</span> : null}
              </p>
            ) : null}
            {socials.length > 0 || followButton ? (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                {followButton}
                {socials.map((s) => (
                  <a key={s.kind} href={s.url} target="_blank" rel="noreferrer" aria-label={s.label}
                    className={`grid size-10 place-items-center rounded-full border ${bandDark ? "border-white/30 text-white" : "border-line bg-white text-ink"}`}>
                    <SocialIcon kind={s.kind} />
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        <nav className="mt-5 space-y-3" aria-label={props.sellerName}>
          {props.products.map((product) => (
            <Link key={product.id} href={withLang(`${props.pagePath}/${product.slug}`, lang)}
              className="flex min-h-[104px] items-stretch gap-4 rounded-3xl border border-line bg-card p-3 shadow-[0_10px_28px_rgba(28,25,21,0.07)] transition hover:shadow-[0_16px_36px_rgba(28,25,21,0.12)]">
              {product.images[0] ? (
                <Image src={product.images[0]} alt="" width={80} height={80} unoptimized={product.images[0].startsWith("/uploads/")} className="size-20 shrink-0 self-center rounded-2xl object-cover" />
              ) : (
                <span className="grid size-20 shrink-0 place-items-center self-center rounded-2xl bg-moss font-serif text-2xl text-forest" aria-hidden>
                  {pick(lang, product.title, product.titleEs).trim().charAt(0).toUpperCase() || "T"}
                </span>
              )}
              <span className="flex min-w-0 flex-1 flex-col py-1">
                <span className="line-clamp-2 text-base font-semibold leading-snug text-ink">{pick(lang, product.title, product.titleEs)}</span>
                <span className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-2">
                  <span className="font-serif text-lg leading-none" style={{ color: accent }}>{listingPrice(product)}</span>
                  {product.cta === "quote" || product.cta === "contact" ? (
                    <span className={`inline-flex h-9 items-center border px-4 text-sm font-medium ${btn}`} style={{ borderColor: accent, color: accent }}>{ctaLabel(product)}</span>
                  ) : (
                    <span className={`inline-flex h-9 items-center px-4 text-sm font-medium text-white ${btn}`} style={{ background: accent }}>{ctaLabel(product)}</span>
                  )}
                </span>
              </span>
            </Link>
          ))}
          {props.products.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Nothing is published yet.</p>
          ) : null}
        </nav>

        {hub.links.length > 0 || hub.showFeedback ? (
          <section className="mt-8">
            <h2 className="px-1 text-xs font-medium uppercase tracking-[0.16em] text-muted">{t.moreLinks}</h2>
            <div className="mt-3 space-y-2">
              {hub.links.map((link) => (
                <a key={link.url + link.title} href={link.url} target="_blank" rel="noreferrer"
                  className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-line bg-card px-4 py-2.5 text-sm font-medium text-ink">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-paper-deep" aria-hidden>↗</span>
                  <span className="flex-1">{pick(lang, link.title, link.titleEs)}</span>
                  <span aria-hidden className="text-muted">›</span>
                </a>
              ))}
              {hub.showFeedback ? (
                <Link href={withLang(`${props.pagePath}/feedback`, lang)}
                  className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-line bg-card px-4 py-2.5 text-sm font-medium text-ink">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full text-white" style={{ background: accent }} aria-hidden>★</span>
                  <span className="flex-1">{t.feedback}</span>
                  <span aria-hidden className="text-muted">›</span>
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}

        <footer className="mt-10 pb-4 text-center">
          <p>
            <Link href={`${props.pagePath}?view=shop${lang === "es" ? "&lang=es" : ""}`} className="text-sm text-muted underline-offset-4 hover:underline">{t.viewShop}</Link>
          </p>
          <p className="mt-3 text-sm text-muted">
            {t.poweredBy} · <Link href="/start" className="font-medium text-forest underline-offset-4 hover:underline">{t.createYourPage}</Link>
          </p>
        </footer>
      </div>
    </main>
  );
}

function SocialIcon({ kind }: { kind: "instagram" | "facebook" | "tiktok" }) {
  if (kind === "instagram") return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none"/></svg>);
  if (kind === "facebook") return (<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M14 8h2.5V4.5H14A4.5 4.5 0 0 0 9.5 9v2H7v3.5h2.5V21H13v-6.5h2.5l.5-3.5h-3V9c0-.6.4-1 1-1Z"/></svg>);
  return (<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M16.6 3c.4 2.2 1.8 3.6 4.1 3.8v3c-1.6 0-3-.5-4.1-1.3v6.3c0 3.4-2.4 5.7-5.6 5.7A5.5 5.5 0 0 1 5.5 15c0-3.2 2.6-5.6 6-5.4v3.1c-1.6-.3-3 .8-3 2.3 0 1.3 1 2.3 2.4 2.3 1.5 0 2.6-1.1 2.6-2.9V3h3.1Z"/></svg>);
}

function ShopPage({
  sellerName,
  username,
  place,
  bio,
  followers,
  following,
  signedIn,
  owner,
  preview,
  pagePath,
  returnTo,
  reviewAverage,
  reviewLabel,
  businesses,
  avatarUrl,
  accent,
  listings,
  reviews,
}: {
  sellerName: string;
  username: string;
  place: string;
  bio: string;
  followers: number;
  following: boolean;
  signedIn: boolean;
  owner: boolean;
  preview: boolean;
  pagePath: string;
  returnTo: string;
  reviewAverage: number | null;
  reviewLabel: string;
  businesses: BusinessProfile[];
  avatarUrl: string;
  accent: string;
  listings: ShopListing[];
  reviews: ShopReview[];
}) {
  const productLabel = listings.length === 1 ? "1 product" : `${listings.length} products`;
  const followerLabel = followers === 1 ? "1 follower" : `${followers} followers`;
  const mark = avatarUrl || businesses.find((business) => business.logo)?.logo || "";
  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(sellerJsonLd({ name: sellerName, username, area: place })) }} />
      <header>
        <Logo />
      </header>
      {preview ? (
        <p className="mt-4 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
          This is the shop customers see, including people who are not signed in.
          <Link href={pagePath} className="ml-2 font-medium text-forest">{owner ? "Back to your tools" : "Back to admin view"}</Link>
        </p>
      ) : null}
      <section className="mt-6 overflow-hidden rounded-[28px] border border-line bg-card">
        <div className="bg-forest px-5 py-6 text-card sm:px-8">
          <p className="text-xs uppercase tracking-[0.18em] text-white/70">Shop</p>
          <div className="mt-3 flex items-center gap-4">
            <SellerAvatar name={sellerName} username={username} image={mark} accent={accent} size={64} />
            <div className="min-w-0">
              <h1 className="font-serif text-4xl leading-tight sm:text-5xl">{sellerName}</h1>
              <p className="mt-1 text-sm text-white/80">@{username}{place ? ` · ${place}` : ""}</p>
            </div>
          </div>
        </div>
        <div className="px-5 py-5 sm:px-8">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            {reviewAverage != null ? (
              <a href="#reviews" className="inline-flex items-center gap-1.5">
                <Stars value={reviewAverage} />
                <span className="font-medium text-ink">{reviewAverage.toFixed(1)}</span>
                <span>{reviewLabel}</span>
              </a>
            ) : null}
            <a href="#products" className="hover:text-ink">{productLabel}</a>
            {followers > 0 ? <span>{followerLabel}</span> : null}
          </p>
          {bio ? <p className="mt-3 max-w-2xl text-sm leading-6">{bio}</p> : null}
          {businesses.length > 0 ? (
            <div className="mt-5 space-y-5 border-t border-line pt-5">
              {businesses.map((business) => (
                <QuoteProfileBlock key={business.id} name={business.name} bio={business.bio} logo={business.logo} photos={business.photos} />
              ))}
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {owner ? null : signedIn ? (
              <form action={toggleFollowSeller}>
                <input type="hidden" name="seller" value={username} />
                <input type="hidden" name="next" value={returnTo} />
                <button className="inline-flex h-10 items-center rounded-full border border-line bg-white px-4 text-sm font-medium text-forest">
                  {following ? "Following" : "Follow"}
                </button>
              </form>
            ) : (
              <Link href={`/login?next=${encodeURIComponent(returnTo)}`} className="inline-flex h-10 items-center rounded-full border border-line bg-white px-4 text-sm font-medium text-forest">
                Follow
              </Link>
            )}
            <CopyText
              value={pagePath}
              label="Copy shop link"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm text-ink"
            />
          </div>
        </div>
      </section>
      <SellerStore
        username={username}
        listings={listings}
        reviews={reviews}
        reviewAverage={reviewAverage}
        canLike={!owner}
        returnTo={returnTo}
      />
    </main>
  );
}

function StaffPage({
  sellerName,
  username,
  email,
  sellerUserId,
  suspended,
  pagePath,
  products,
  reviewAverage,
  reviews,
}: {
  sellerName: string;
  username: string;
  email: string;
  sellerUserId: string;
  suspended: boolean;
  pagePath: string;
  products: Product[];
  reviewAverage: number | null;
  reviews: ShopReview[];
}) {
  const reviewLabel = reviews.length === 1 ? "1 review" : `${reviews.length} reviews`;
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-6">
      <header className="flex items-center justify-between gap-3">
        <Logo />
        <p className="text-sm text-muted">Admin</p>
      </header>
      <div className="mt-3">
        <BackButton href="/admin/users" />
      </div>
      <section className="mt-6 rounded-3xl border border-line bg-card p-5">
        <p className="text-xs font-medium tracking-[0.14em] text-muted uppercase">Staff view</p>
        <h1 className="mt-2 font-serif text-4xl">{sellerName}</h1>
        {email ? <p className="mt-2 text-sm text-muted">{email}</p> : null}
        <p className="mt-1 text-sm text-muted">{username}{suspended ? " · Suspended" : ""}</p>
        <p className="mt-3 text-sm leading-6 text-muted">
          Customers see the shop, not this page. The shop lists live products, reviews, and likes. People can like a product without signing in.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href={`${pagePath}?shop=1`} className="inline-flex h-10 items-center rounded-full bg-forest px-4 text-sm font-medium text-card">View shop</Link>
          {sellerUserId ? (
            <form action={enterSellerAccount}>
              <input type="hidden" name="id" value={sellerUserId} />
              <button className="inline-flex h-10 items-center rounded-full border border-line bg-white px-4 text-sm font-medium text-forest">Open account</button>
            </form>
          ) : null}
        </div>
      </section>
      <section className="mt-8">
        <h2 className="text-lg font-semibold">Listings</h2>
        {products.length === 0 ? <p className="mt-3 text-muted">No listings.</p> : null}
        <ul className="mt-3 space-y-3">
          {products.map((product) => {
            const live = isTwigLive(product);
            return (
              <li key={product.id} className="flex gap-3 rounded-3xl border border-line bg-card p-3">
                <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl bg-paper-deep">
                  {product.images[0] ? (
                    <Image src={product.images[0]} alt="" fill unoptimized={product.images[0].startsWith("/uploads/")} className="object-cover" sizes="64px" />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 font-medium">{product.title.trim() || "Untitled"}</p>
                    <span className="shrink-0 rounded-full bg-paper-deep px-2 py-0.5 text-xs text-muted">{listingState(product)}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted">{listingPrice(product)}{product.demo ? " · Demo" : ""}</p>
                  <div className="mt-2 flex gap-4 text-sm">
                    <Link href={`/dashboard/products/${product.id}`} className="font-medium text-forest">Edit</Link>
                    {live ? <Link href={`/${username}/${product.slug}`} className="font-medium text-forest">Open</Link> : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="mt-8">
        <div className="flex items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">Reviews</h2>
          {reviews.length > 0 && reviewAverage != null ? (
            <p className="flex items-center gap-1.5 text-sm text-forest">
              <Stars value={reviewAverage} />
              <span className="font-medium text-ink">{reviewAverage.toFixed(1)}</span>
            </p>
          ) : (
            <p className="text-sm text-muted">{reviewLabel}</p>
          )}
        </div>
        {reviews.length === 0 ? <p className="mt-3 text-muted">No reviews yet.</p> : null}
        <ul className="mt-3 space-y-3">
          {reviews.map((review) => (
            <li key={review.id} className="rounded-3xl border border-line bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium">{review.name}</p>
                <Stars value={review.overall} />
              </div>
              {review.productTitle ? <p className="mt-1 text-sm text-muted">{review.productTitle}</p> : null}
              {review.body ? <p className="mt-2 text-sm leading-6">{review.body}</p> : null}
              <p className="mt-2 text-xs text-muted">{review.when}</p>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function shopListing(product: PublicProduct, like: { count: number; liked: boolean } | undefined): ShopListing {
  const cta = ctaCopy(product.cta);
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    priceLabel: listingPrice(product),
    ctaLabel: product.cta === "buy" ? product.buttonLabel || cta.label : cta.label,
    ctaHref: cta.href,
    image: product.images[0] ?? "",
    categoryKind: product.categoryKind || (product.cta === "buy" || product.cta === "file" ? "product" : "service"),
    categoryGroup: product.categoryGroup,
    category: product.category,
    demo: product.demo,
    likes: like?.count ?? 0,
    liked: Boolean(like?.liked),
  };
}

function shopReview(review: ReviewRecord, username: string, liveSlugs: Set<string>): ShopReview {
  return {
    id: review.id,
    name: review.displayName,
    overall: review.overall,
    body: review.body,
    when: formatDate(review.createdAt),
    productTitle: review.productTitle,
    productHref: review.productSlug && liveSlugs.has(review.productSlug) ? `/${username}/${review.productSlug}` : "",
    images: review.images,
  };
}

function listingState(product: Product) {
  if (product.moderationStatus === "restricted") return "Restricted";
  if (product.billingStatus === "paused") return "Paused";
  if (product.status === "deactivated") return "Inactive";
  if (product.status === "draft") return "Draft";
  if (isTwigLive(product) && product.deactivatesAt) return "Ending";
  if (isTwigLive(product)) return "Live";
  return "Hidden";
}

function sellerLocation(locations: string[]) {
  const counts = new Map<string, number>();
  for (const raw of locations) {
    const label = placeLabel(raw);
    if (!label) continue;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  let best = "";
  let bestCount = 0;
  for (const [label, count] of counts) {
    if (count > bestCount) {
      best = label;
      bestCount = count;
    }
  }
  return best;
}

function placeLabel(value: string) {
  const parts = value.split(",").map((item) => item.trim()).filter(Boolean);
  if (parts.length === 0) return "";
  const last = parts[parts.length - 1] ?? "";
  const body = /^(ca|us|canada|united states|usa)$/i.test(last) ? parts.slice(0, -1) : parts;
  if (body.length === 0) return "";
  if (body.length === 1) return body[0] ?? "";
  const region = body[body.length - 1] ?? "";
  const name = PROVINCES.CA[region.toUpperCase()] || PROVINCES.US[region.toUpperCase()] || region;
  return `${body.slice(0, -1).join(", ")}, ${name}`;
}

function StarIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden className="text-forest">
      <path d="M10 1.8 12.4 7l5.6.5-4.2 3.7 1.3 5.5L10 13.8 4.9 16.7l1.3-5.5L2 7.5 7.6 7 10 1.8Z" fill="currentColor" />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5.5 19.2c1.2-3 3.5-4.4 6.5-4.4s5.3 1.4 6.5 4.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function manageListing(product: Product, next: string, waiveFee: boolean) {
  const ending = isTwigLive(product) && Boolean(product.deactivatesAt);
  const anchor = product.status === "deactivated" && product.deactivatedAt ? product.deactivatedAt : product.deactivatesAt || product.paidUntil || "";
  return {
    productId: product.id,
    mode: product.status === "deactivated" ? ("deactivated" as const) : ending ? ("ending" as const) : ("live" as const),
    endsLabel: product.deactivatesAt ? formatBillingDate(product.deactivatesAt) : product.paidUntil ? formatBillingDate(product.paidUntil) : "",
    deleteLabel: anchor ? formatBillingDate(addDays(anchor, DEACTIVATION_GRACE_DAYS), true) : "",
    stillPaid: listingStillPaid(product),
    waiveFee,
    next,
  };
}

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const segment = sellerPath(username);
  if (!segment) return { title: "Seller" };
  const seller = await getPublicSeller(segment);
  if (!seller) return { title: "Seller" };
  return {
    title: seller.displayName,
    description: `Shop ${seller.displayName} on Twigigi.`,
  };
}
