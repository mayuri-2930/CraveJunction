import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "no-store, no-cache, must-revalidate" };
const ALLOWED_ROLES = ["KITCHEN", "ADMIN", "STAFF"];

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authorized." }, { status: 401, headers: HEADERS });
  if (!ALLOWED_ROLES.includes(session.role)) return NextResponse.json({ error: "Not authorized." }, { status: 403, headers: HEADERS });
  try {
    const cards = await sql<{
      order_id: string; order_type: "DINE_IN" | "TAKEAWAY"; created_at: string; table_number: string | null;
      items: { id: string; menu_item_id: number; name: string; quantity: number; notes: string | null; kot_status: string; created_at: string }[];
    }[]>`
      SELECT o.id AS order_id,
             o.order_type,
             o.created_at,
             ct.table_number,
             json_agg(json_build_object(
               'id', oi.id,
               'menu_item_id', oi.menu_item_id,
               'name', mi.name,
               'quantity', oi.quantity,
               'notes', oi.notes,
               'kot_status', oi.kot_status,
               'created_at', oi.created_at
             ) ORDER BY oi.created_at) AS items
      FROM orders o
      LEFT JOIN cafe_tables ct ON ct.id = o.table_id
      JOIN order_items oi ON oi.order_id = o.id
      JOIN menu_items mi ON mi.id = oi.menu_item_id
      WHERE o.status = 'OPEN'
        AND oi.kot_status IN ('PENDING', 'PREPARING')
        AND NOT oi.is_cancelled
      GROUP BY o.id, ct.table_number
      ORDER BY o.created_at ASC
    `;
    return NextResponse.json({ cards }, { headers: HEADERS });
  } catch {
    return NextResponse.json({ error: "Could not load kitchen queue." }, { status: 500, headers: HEADERS });
  }
}
