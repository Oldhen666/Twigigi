import { connection } from "next/server";
import { buyFeedRows, feedXml } from "@/lib/catalog-feed";
import { appUrl } from "@/lib/format";
import { sellerFeedProducts } from "@/lib/seller-feed";

export async function GET(_request: Request, { params }: { params: Promise<{ username: string }> }) {
  await connection();
  const { username } = await params;
  const feed = sellerFeedProducts(username, "xml");
  if (feed.redirect) return Response.redirect(feed.redirect, 308);
  if (!feed.products || !feed.seller) return new Response("Not found", { status: 404 });
  return new Response(feedXml(buyFeedRows(feed.products), {
    name: feed.seller.displayName,
    url: `${appUrl()}/${feed.seller.publicId}`,
  }), {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
