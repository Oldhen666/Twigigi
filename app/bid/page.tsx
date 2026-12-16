import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { fetchAPC, fetchCanadaBuys, type BidOpportunity } from "@/lib/bid-screen";
import Dashboard from "./dashboard";

export const metadata: Metadata = { title: "Bid (private test)", robots: { index: false, follow: false } };

export default async function BidPage() {
  await requireAdmin();
  const [cb, apc] = await Promise.all([
    fetchCanadaBuys().catch(() => [] as BidOpportunity[]),
    fetchAPC().catch(() => ({ items: [] as BidOpportunity[], status: "APC 拉取失败" })),
  ]);
  return <Dashboard items={[...apc.items, ...cb]} status={apc.status} />;
}
