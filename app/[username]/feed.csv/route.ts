import { connection } from "next/server";
import { buyFeedRows, feedCsv } from "@/lib/catalog-feed";
import { sellerFeedProducts } from "@/lib/seller-feed";

export async function GET(_request: Request, { params }: { params: Promise<{ username: string }> }) {
  await connection();
  const { username } = await params;
  const feed = sellerFeedProducts(username, "csv");
  if (feed.redirect) return Response.redirect(feed.redirect, 308);
  if (!feed.products) return new Response("Not found", { status: 404 });
  return new Response(feedCsv(buyFeedRows(feed.products)), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
