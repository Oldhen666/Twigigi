import { connection } from "next/server";
import { requireSeller } from "@/lib/auth";
import { listEmailSignups } from "@/lib/db";

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

export async function GET() {
  await connection();
  const user = await requireSeller();
  const rows = listEmailSignups(user.id);
  const csv = ["email,name,signed_up_at", ...rows.map((r) => [csvCell(r.email), csvCell(r.name), csvCell(r.createdAt)].join(","))].join("\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="twigigi-email-signups.csv"',
    },
  });
}
