import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "no-store, no-cache, must-revalidate" };
const ALLOWED_ROLES = ["STAFF", "ADMIN"];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authorized." }, { status: 401, headers: HEADERS });
  if (!ALLOWED_ROLES.includes(session.role)) return NextResponse.json({ error: "Not authorized." }, { status: 403, headers: HEADERS });
  const { orderId } = await params;
  if (!UUID_PATTERN.test(orderId)) return NextResponse.json({ error: "Invalid order." }, { status: 400, headers: HEADERS });
  try {
    const [order] = await sql<{ id: string }[]>`
      SELECT id FROM orders WHERE id = ${orderId}::uuid AND status = 'OPEN' LIMIT 1
    `;
    if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404, headers: HEADERS });
    const [items, totals] = await Promise.all([
      sql<{
        id: string; order_id: string; menu_item_id: number; name: string; display_code: string | null; category: string;
        quantity: number; unit_price: string | number;
        notes: string | null; kot_status: string; is_cancelled: boolean; created_at: string;
      }[]>`
        SELECT oi.id, oi.order_id, oi.menu_item_id, mi.name, mi.display_code, mi.category,
               oi.quantity, oi.unit_price, oi.notes, oi.kot_status, oi.is_cancelled, oi.created_at
        FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id
        WHERE oi.order_id = ${orderId}::uuid
        ORDER BY oi.created_at
      `,
      sql<{ total: string | number }[]>`
        SELECT coalesce(sum(quantity * unit_price) FILTER (WHERE NOT is_cancelled), 0) AS total
        FROM order_items WHERE order_id = ${orderId}::uuid
      `,
    ]);
    return NextResponse.json({ orderId: order.id, items, total: Number(totals[0]?.total ?? 0) }, { headers: HEADERS });
  } catch {
    return NextResponse.json({ error: "Could not load order." }, { status: 500, headers: HEADERS });
  }
}
