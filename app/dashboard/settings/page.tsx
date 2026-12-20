import { Suspense } from "react";
import { HubSettingsForm } from "@/components/hub-settings-form";
import { requireSeller } from "@/lib/auth";
import { sellerProducts } from "@/lib/db";
import { isTwigLive } from "@/lib/format";
import { listingPrice } from "@/lib/quote-price";

async function SettingsScreen({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSeller();
  const query = await searchParams;
  const listings = sellerProducts(user.id)
    .filter((product) => isTwigLive(product))
    .slice(0, 6)
    .map((product) => ({
      title: product.title,
      priceLabel: listingPrice(product),
      image: product.images[0] ?? "",
    }));
  return (
    <main className="mx-auto w-full max-w-[1360px] px-5 pb-16">
      <h1 className="mt-6 font-serif text-3xl">Settings</h1>
      <p className="mt-1 text-sm text-muted">Manage your shop page, appearance, links, and business settings.</p>
      <div className="mt-6">
        <HubSettingsForm
          initial={user.hub}
          bio={user.bio}
          displayName={user.displayName}
          username={user.username}
          listings={listings}
          saved={query.saved === "hub"}
          error={query.error === "avatar"}
        />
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
