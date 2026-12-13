import Image from "next/image";
import Link from "next/link";
import { Stars } from "@/components/stars";
import { storedUpload } from "@/lib/uploads";
import { ui, withLang, type Lang } from "@/lib/i18n";
import { findUserById, sellerBusinessProfiles, sellerReviewSummary } from "@/lib/db";
import type { PublicProduct } from "@/lib/types";
import { monogramColour } from "@/lib/hub";

export { monogramColour };

export function SellerAvatar({
  name,
  username,
  image,
  accent,
  size = 48,
}: {
  name: string;
  username: string;
  image?: string;
  accent?: string;
  size?: number;
}) {
  if (image) {
    return (
      <Image
        src={image}
        alt=""
        width={size}
        height={size}
        unoptimized={storedUpload(image) || image.startsWith("http")}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  const initial = name.trim().charAt(0).toUpperCase() || username.charAt(0).toUpperCase() || "T";
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-serif text-white"
      style={{
        width: size,
        height: size,
        background: monogramColour(username, accent),
        fontSize: Math.round(size * 0.44),
      }}
    >
      {initial}
    </span>
  );
}

export function SellerIdentityStrip({
  name,
  username,
  image,
  accent,
  location,
  rating,
  lang = "en",
}: {
  name: string;
  username: string;
  image?: string;
  accent?: string;
  location?: string;
  rating?: { average: number | null; count: number };
  lang?: Lang;
}) {
  const t = ui(lang);
  const shopHref = withLang(`/${username}`, lang);
  return (
    <div className="flex items-center gap-3">
      <Link href={shopHref} className="flex min-w-0 flex-1 items-center gap-3" aria-label={`${name} — ${t.viewShopButton}`}>
        <SellerAvatar name={name} username={username} image={image} accent={accent} />
        <span className="min-w-0">
          <span className="block truncate text-base font-semibold leading-tight text-ink">{name}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm leading-tight text-muted">
            <span>@{username}</span>
            {location ? <span className="truncate">{location}</span> : null}
            {rating && rating.count > 0 && rating.average != null ? (
              <span className="inline-flex items-center gap-1 text-forest">
                <Stars value={rating.average} />
                <span className="font-medium text-ink">{rating.average.toFixed(1)}</span>
                <span>({rating.count})</span>
              </span>
            ) : null}
          </span>
        </span>
      </Link>
      <Link
        href={shopHref}
        className="inline-flex h-9 shrink-0 items-center rounded-full border border-line bg-white px-4 text-sm font-medium text-forest"
      >
        {t.viewShopButton}
      </Link>
    </div>
  );
}

// Avatar fallback chain: uploaded logo/avatar -> quote business logo ->
// monogram (handled by SellerAvatar when image is ""). Product photos are
// deliberately not used: shrunk into a small circle they read as clutter.
export function sellerImageFor(product: PublicProduct) {
  const seller = findUserById(product.userId);
  const businessLogo = sellerBusinessProfiles(product.userId, null).find((b) => b.logo)?.logo || "";
  return {
    image: seller?.hub.avatarUrl || businessLogo || "",
    accent: seller?.hub.accent || "",
  };
}

export function SellerIdentityForProduct({
  product,
  name,
  lang = "en",
}: {
  product: PublicProduct;
  name?: string;
  lang?: Lang;
}) {
  const { image, accent } = sellerImageFor(product);
  return (
    <SellerIdentityStrip
      name={name || product.displayName}
      username={product.username}
      image={image}
      accent={accent}
      location={product.cta === "file" ? "" : product.location}
      rating={sellerReviewSummary(product.userId)}
      lang={lang}
    />
  );
}
