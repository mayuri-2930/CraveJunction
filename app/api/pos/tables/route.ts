import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "no-store, no-cache, must-revalidate" };
const ALLOWED_ROLES = ["STAFF", "ADMIN"];

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authorized." }, { status: 401, headers: HEADERS });
  if (!ALLOWED_ROLES.includes(session.role)) return NextResponse.json({ error: "Not authorized." }, { status: 403, headers: HEADERS });
  try {
    const [tables, takeaways] = await Promise.all([
      sql<{
        id: number; table_number: string; zone: "INNER" | "OUTER"; status: "AVAILABLE" | "OCCUPIED";
        has_open_order: boolean; open_order_id: string | null; open_order_created_at: string | null;
      }[]>`
        SELECT ct.id, ct.table_number, ct.zone, ct.status,
               EXISTS (SELECT 1 FROM orders o WHERE o.table_id = ct.id AND o.status = 'OPEN') AS has_open_order,
               (SELECT o.id FROM orders o WHERE o.table_id = ct.id AND o.status = 'OPEN' LIMIT 1) AS open_order_id,
               (SELECT o.created_at FROM orders o WHERE o.table_id = ct.id AND o.status = 'OPEN' LIMIT 1) AS open_order_created_at
        FROM cafe_tables ct
        ORDER BY ct.zone, ct.table_number::int
      `,
      sql<{ id: string; created_at: string }[]>`
        SELECT id, created_at FROM orders
        WHERE order_type = 'TAKEAWAY' AND status = 'OPEN'
        LIMIT 1
      `,
    ]);
    return NextResponse.json({ tables, takeawayOrderId: takeaways[0]?.id ?? null, takeawayCreatedAt: takeaways[0]?.created_at ?? null }, { headers: HEADERS });
  } catch {
    return NextResponse.json({ error: "Could not load tables." }, { status: 500, headers: HEADERS });
  }
}
