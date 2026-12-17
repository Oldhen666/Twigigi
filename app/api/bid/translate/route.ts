import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { translateZh } from "@/lib/bid-translate";
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const { texts } = (await request.json()) as { texts: string[] };
  return NextResponse.json({ texts: await translateZh((texts ?? []).slice(0, 60)) });
}
