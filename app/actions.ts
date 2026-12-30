"use server";

import { cookies } from "next/headers";
import { sql } from "@/lib/db";
import { requireRole, sessionCookieOptions, signSession } from "@/lib/session";
import type { CafeTable, KitchenOrder, MenuItem, Order, OrderLine, PaymentMethod, PosBootstrap, Role } from "@/lib/types";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };
type Credential = { id: number; email: string; role: Role; full_name: string };
const STAFF_ROLES: Role[] = ["STAFF", "ADMIN"];
const KITCHEN_ROLES: Role[] = ["KITCHEN", "ADMIN", "STAFF"];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function failure<T = never>(error: string): ActionResult<T> { return { ok: false, error }; }
function success<T>(data: T): ActionResult<T> { return { ok: true, data }; }
function messageOf(error: unknown, fallback: string) { return error instanceof Error ? error.message : fallback; }
function logServerError(context: string, error: unknown) {
  const detail = error instanceof Error ? error : new Error("Unknown server error.");
  const urls = [process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED].filter((value): value is string => Boolean(value));
  const message = urls.reduce((result, url) => result.split(url).join("[redacted database URL]"), detail.message);
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
  console.error(context, {
    name: detail.name,
    message,
    ...(code ? { code } : {}),
  });
}
async function authorized(roles: Role[]) {
  try { return { user: await requireRole(roles), error: null }; }
  catch { return { user: null, error: "Not authorized." }; }
}

export async function loginAction(emailInput: string, passwordInput: string): Promise<ActionResult<{ redirectTo: string }>> {
  const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
  const password = typeof passwordInput === "string" ? passwordInput : "";
  if (!email || !password || email.length > 254 || password.length > 256) return failure("Invalid email or password.");

  let rows: Credential[];
  try {
    rows = await sql<Credential[]>`
      SELECT id, email, role, full_name
      FROM login_credentials
      WHERE lower(btrim(email)) = ${email} AND password = ${password}
      LIMIT 1
    `;
  } catch (error) {
    logServerError("[loginAction] database lookup failed", error);
    return failure("Login is temporarily unavailable. Please try again.");
  }

  const user = rows[0];
  if (!user) return failure("Invalid email or password.");

  try {
    const jar = await cookies();
    jar.set("crave_session", signSession({ id: user.id, email: user.email, role: user.role, full_name: user.full_name }), sessionCookieOptions);
    return success({ redirectTo: user.role === "KITCHEN" ? "/kitchen" : "/pos" });
  } catch (error) {
    logServerError("[loginAction] session creation failed", error);
    return failure("Login is temporarily unavailable. Please try again.");
  }
}

export async function logoutAction(): Promise<ActionResult<null>> {
  const auth = await authorized(["ADMIN", "STAFF", "KITCHEN"]);
  if (auth.error) return failure(auth.error);
  try {
    const jar = await cookies();
    jar.delete("crave_session");
    return success(null);
  } catch { return failure("Could not log out."); }
}

async function queryPosBootstrap(): Promise<PosBootstrap> {
  const [rawMenu, tables, orders] = await Promise.all([
    sql<MenuItem[]>`SELECT id, display_code, category, name, price, is_available, sort_order
      FROM menu_items WHERE is_available = true ORDER BY sort_order, name`,
    sql<CafeTable[]>`SELECT id, table_number, zone, status FROM cafe_tables ORDER BY table_number::int`,
    sql<Order[]>`SELECT id, table_id, order_type, status, created_at FROM orders WHERE status = 'OPEN' ORDER BY created_at`,
  ]);
  const menu = rawMenu.map((item) => ({ ...item, price: Number(item.price) }));
  const orderIds = orders.map((order) => order.id);
  if (!orderIds.length) return { menu, tables, orders, items: [] };
  const rawItems = await sql<OrderLine[]>`
    SELECT id, order_id, menu_item_id, quantity, unit_price, notes, kot_status, is_cancelled, created_at
    FROM order_items
    WHERE order_id = ANY(${orderIds}::uuid[]) AND NOT is_cancelled
    ORDER BY created_at
  `;
  const menuById = new Map(menu.map((item) => [item.id, item]));
  const items = rawItems.map((line) => ({
    ...line,
    quantity: Number(line.quantity),
    unit_price: Number(line.unit_price),
    menu_item: menuById.get(line.menu_item_id),
  }));
  return { menu, tables, orders, items };
}

export async function loadPosBootstrap(): Promise<ActionResult<PosBootstrap>> {
  const auth = await authorized(STAFF_ROLES);
  if (auth.error) return failure(auth.error);
  try { return success(await queryPosBootstrap()); }
  catch (error) { return failure(messageOf(error, "Could not load POS data.")); }
}

export async function startOrder(orderTypeInput: "DINE_IN" | "TAKEAWAY", tableIdInput: number | null): Promise<ActionResult<string>> {
  const auth = await authorized(STAFF_ROLES);
  if (auth.error) return failure(auth.error);
  if (orderTypeInput !== "DINE_IN" && orderTypeInput !== "TAKEAWAY") return failure("Invalid order type.");
  const tableId = tableIdInput === null ? null : Number(tableIdInput);
  if ((orderTypeInput === "DINE_IN" && (!Number.isInteger(tableId) || Number(tableId) < 1)) || (orderTypeInput === "TAKEAWAY" && tableId !== null)) return failure("Invalid table selection.");
  try {
    const rows = await sql<{ id: string }[]>`SELECT start_order(${orderTypeInput}, ${tableId}) AS id`;
    return rows[0]?.id ? success(rows[0].id) : failure("Could not start order.");
  } catch (error) { return failure(messageOf(error, "Could not start order.")); }
}

export async function addMenuItem(orderIdInput: string, menuItemIdInput: number): Promise<ActionResult<string>> {
  const auth = await authorized(STAFF_ROLES);
  if (auth.error) return failure(auth.error);
  const menuItemId = Number(menuItemIdInput);
  if (!UUID_PATTERN.test(orderIdInput) || !Number.isInteger(menuItemId) || menuItemId < 1) return failure("Invalid order item.");
  try {
    const rows = await sql<{ id: string }[]>`SELECT add_order_item(${orderIdInput}::uuid, ${menuItemId}) AS id`;
    return rows[0]?.id ? success(rows[0].id) : failure("Could not add item.");
  } catch (error) { return failure(messageOf(error, "Could not add item.")); }
}

export async function updateOrderQuantity(itemIdInput: string, quantityInput: number): Promise<ActionResult<null>> {
  const auth = await authorized(STAFF_ROLES);
  if (auth.error) return failure(auth.error);
  const quantity = Number(quantityInput);
  if (!UUID_PATTERN.test(itemIdInput) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return failure("Quantity must be between 1 and 99.");
  try {
    const rows = await sql<{ id: string }[]>`
      UPDATE order_items oi SET quantity = ${quantity}, updated_at = now()
      FROM orders o
      WHERE oi.id = ${itemIdInput}::uuid AND oi.order_id = o.id AND o.status = 'OPEN' AND NOT oi.is_cancelled
      RETURNING oi.id
    `;
    return rows.length ? success(null) : failure("This order line is no longer active.");
  } catch (error) { return failure(messageOf(error, "Could not update quantity.")); }
}

export async function updateOrderLine(itemIdInput: string, quantityInput: number, notesInput: string): Promise<ActionResult<null>> {
  const auth = await authorized(STAFF_ROLES);
  if (auth.error) return failure(auth.error);
  const quantity = Number(quantityInput);
  const notes = typeof notesInput === "string" ? notesInput.trim() : "";
  if (!UUID_PATTERN.test(itemIdInput) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99 || notes.length > 500) return failure("Check the quantity and kitchen notes.");
  try {
    const rows = await sql<{ id: string }[]>`
      UPDATE order_items oi SET quantity = ${quantity}, notes = ${notes || null}, updated_at = now()
      FROM orders o
      WHERE oi.id = ${itemIdInput}::uuid AND oi.order_id = o.id AND o.status = 'OPEN' AND NOT oi.is_cancelled
      RETURNING oi.id
    `;
    return rows.length ? success(null) : failure("This order line is no longer active.");
  } catch (error) { return failure(messageOf(error, "Could not update item.")); }
}

export async function cancelOrderLine(itemIdInput: string): Promise<ActionResult<boolean>> {
  const auth = await authorized(STAFF_ROLES);
  if (auth.error) return failure(auth.error);
  if (!UUID_PATTERN.test(itemIdInput)) return failure("Invalid order item.");
  try {
    const rows = await sql<{ id: string }[]>`
      UPDATE order_items oi SET is_cancelled = TRUE, updated_at = NOW()
      FROM orders o
      WHERE oi.id = ${itemIdInput}::uuid AND oi.order_id = o.id AND o.status = 'OPEN'
        AND oi.kot_status = 'PENDING' AND NOT oi.is_cancelled
      RETURNING oi.id
    `;
    return success(rows.length > 0);
  } catch (error) { return failure(messageOf(error, "Could not cancel item.")); }
}

export async function finalizeOrder(orderIdInput: string, paymentMethodInput: PaymentMethod, phoneInput: string, nameInput: string): Promise<ActionResult<string>> {
  const auth = await authorized(STAFF_ROLES);
  if (auth.error) return failure(auth.error);
  const methods: PaymentMethod[] = ["UPI", "CASH", "CARD"];
  const phone = typeof phoneInput === "string" ? phoneInput.trim() : "";
  const name = typeof nameInput === "string" ? nameInput.trim() : "";
  if (!UUID_PATTERN.test(orderIdInput) || !methods.includes(paymentMethodInput) || phone.length > 40 || name.length > 160) return failure("Check the payment and customer details.");
  if (phone && !/^[0-9+()\s-]{6,40}$/.test(phone)) return failure("Enter a valid phone number.");
  try {
    const [row] = await sql<{ invoice_id: string }[]>`
      SELECT finalize_order_and_bill(
        ${orderIdInput}::uuid,
        ${paymentMethodInput},
        ${phone || null},
        ${name || null}
      ) AS invoice_id
    `;
    return row?.invoice_id ? success(row.invoice_id) : failure("Could not complete this bill.");
  } catch (error) { return failure(messageOf(error, "Could not complete this bill.")); }
}

async function queryKitchenOrders(): Promise<KitchenOrder[]> {
  const rows = await sql<{ order_id: string; table_number: string | null; created_at: string; items: KitchenOrder["items"] }[]>`
    SELECT o.id AS order_id,
           o.created_at,
           ct.table_number,
           json_agg(json_build_object(
             'id', oi.id,
             'quantity', oi.quantity,
             'notes', oi.notes,
             'kot_status', oi.kot_status,
             'created_at', oi.created_at,
             'name', mi.name
           ) ORDER BY oi.created_at) AS items
    FROM orders o
    LEFT JOIN cafe_tables ct ON ct.id = o.table_id
    JOIN order_items oi ON oi.order_id = o.id
    JOIN menu_items mi ON mi.id = oi.menu_item_id
    WHERE o.status = 'OPEN' AND oi.kot_status IN ('PENDING', 'PREPARING') AND NOT oi.is_cancelled
    GROUP BY o.id, ct.table_number
    ORDER BY o.created_at ASC
  `;
  return rows.map((row) => ({ id: row.order_id, table_number: row.table_number, created_at: row.created_at, items: row.items }));
}

export async function loadKitchenOrders(): Promise<ActionResult<KitchenOrder[]>> {
  const auth = await authorized(KITCHEN_ROLES);
  if (auth.error) return failure(auth.error);
  try { return success(await queryKitchenOrders()); }
  catch (error) { return failure(messageOf(error, "Could not load kitchen orders.")); }
}

export async function acceptKitchenOrder(orderIdInput: string): Promise<ActionResult<null>> {
  const auth = await authorized(KITCHEN_ROLES);
  if (auth.error) return failure(auth.error);
  if (!UUID_PATTERN.test(orderIdInput)) return failure("Invalid order.");
  try {
    await sql`UPDATE order_items SET kot_status = 'PREPARING', updated_at = now()
      WHERE order_id = ${orderIdInput}::uuid AND kot_status = 'PENDING' AND NOT is_cancelled`;
    return success(null);
  } catch (error) { return failure(messageOf(error, "Could not accept order.")); }
}

export async function markKitchenItemReady(itemIdInput: string): Promise<ActionResult<null>> {
  const auth = await authorized(KITCHEN_ROLES);
  if (auth.error) return failure(auth.error);
  if (!UUID_PATTERN.test(itemIdInput)) return failure("Invalid order item.");
  try {
    await sql`UPDATE order_items SET kot_status = 'READY', updated_at = now()
      WHERE id = ${itemIdInput}::uuid AND kot_status = 'PREPARING' AND NOT is_cancelled`;
    return success(null);
  } catch (error) { return failure(messageOf(error, "Could not update item.")); }
}

export async function markKitchenOrderReady(orderIdInput: string): Promise<ActionResult<null>> {
  const auth = await authorized(KITCHEN_ROLES);
  if (auth.error) return failure(auth.error);
  if (!UUID_PATTERN.test(orderIdInput)) return failure("Invalid order.");
  try {
    await sql`UPDATE order_items SET kot_status = 'READY', updated_at = now()
      WHERE order_id = ${orderIdInput}::uuid AND kot_status = 'PREPARING' AND NOT is_cancelled`;
    return success(null);
  } catch (error) { return failure(messageOf(error, "Could not mark order ready.")); }
}

export type InvoiceView = {
  id: string; invoice_number: string; billed_at: string; subtotal: number; grand_total: number;
  payment_method: PaymentMethod; table_number: string | null;
  lines: { name: string; quantity: number; amount: number }[];
};

export type AnalysisSnapshot = {
  today: { earnings: number; bills: number; dishesSold: number; averageBill: number };
  weekly: { day: string; earnings: number; bills: number; dishesSold: number }[];
  topDishes: { name: string; category: string; quantity: number; earnings: number }[];
  topCategories: { category: string; quantity: number }[];
  combos: { first: string; second: string; orders: number }[];
  paymentMix: { method: PaymentMethod; earnings: number; bills: number }[];
};

export async function loadAnalysis(): Promise<ActionResult<AnalysisSnapshot>> {
  const auth = await authorized(["ADMIN"]);
  if (auth.error) return failure(auth.error);
  try {
    const [todayRows, weeklyRows, topDishRows, topCategoryRows, comboRows, paymentRows] = await Promise.all([
      sql<{ earnings: string | number; bills: number; dishes_sold: number | string; average_bill: string | number }[]>`
        SELECT
          (SELECT coalesce(sum(grand_total), 0) FROM invoices
           WHERE (billed_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date) AS earnings,
          (SELECT count(*)::int FROM invoices
           WHERE (billed_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date) AS bills,
          (SELECT coalesce(sum(oi.quantity), 0)::int FROM invoices i
           JOIN order_items oi ON oi.order_id = i.order_id
           WHERE (i.billed_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date
             AND NOT oi.is_cancelled) AS dishes_sold,
          (SELECT coalesce(avg(grand_total), 0) FROM invoices
           WHERE (billed_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date) AS average_bill
      `,
      sql<{ day: string; earnings: string | number; bills: number; dishes_sold: string | number }[]>`
        WITH bounds AS (
          SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today
        ), calendar AS (
          SELECT generate_series((today - 6)::timestamp, today::timestamp, interval '1 day')::date AS day
          FROM bounds
        ), daily_sales AS (
          SELECT (billed_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
                 sum(grand_total) AS earnings, count(*)::int AS bills
          FROM invoices
          WHERE (billed_at AT TIME ZONE 'Asia/Kolkata')::date >= (SELECT today - 6 FROM bounds)
          GROUP BY (billed_at AT TIME ZONE 'Asia/Kolkata')::date
        ), daily_dishes AS (
          SELECT (i.billed_at AT TIME ZONE 'Asia/Kolkata')::date AS day, sum(oi.quantity)::int AS dishes_sold
          FROM invoices i JOIN order_items oi ON oi.order_id = i.order_id
          WHERE NOT oi.is_cancelled
            AND (i.billed_at AT TIME ZONE 'Asia/Kolkata')::date >= (SELECT today - 6 FROM bounds)
          GROUP BY (i.billed_at AT TIME ZONE 'Asia/Kolkata')::date
        )
        SELECT to_char(c.day, 'YYYY-MM-DD') AS day,
               coalesce(s.earnings, 0) AS earnings,
               coalesce(s.bills, 0) AS bills,
               coalesce(d.dishes_sold, 0) AS dishes_sold
        FROM calendar c
        LEFT JOIN daily_sales s ON s.day = c.day
        LEFT JOIN daily_dishes d ON d.day = c.day
        ORDER BY c.day
      `,
      sql<{ name: string; category: string; quantity: number | string; earnings: string | number }[]>`
        SELECT mi.name, mi.category, sum(oi.quantity)::int AS quantity,
               sum(oi.quantity * oi.unit_price) AS earnings
        FROM invoices i
        JOIN order_items oi ON oi.order_id = i.order_id
        JOIN menu_items mi ON mi.id = oi.menu_item_id
        WHERE i.billed_at >= now() - interval '30 days' AND NOT oi.is_cancelled
        GROUP BY mi.id, mi.name, mi.category
        ORDER BY quantity DESC, earnings DESC
        LIMIT 5
      `,
      sql<{ category: string; quantity: number | string }[]>`
        SELECT mi.category, sum(oi.quantity)::int AS quantity
        FROM invoices i
        JOIN order_items oi ON oi.order_id = i.order_id
        JOIN menu_items mi ON mi.id = oi.menu_item_id
        WHERE i.billed_at >= now() - interval '30 days' AND NOT oi.is_cancelled
        GROUP BY mi.category
        ORDER BY quantity DESC
        LIMIT 6
      `,
      sql<{ first: string; second: string; orders: number }[]>`
        SELECT first_item.name AS first, second_item.name AS second, count(DISTINCT i.order_id)::int AS orders
        FROM invoices i
        JOIN order_items first_line ON first_line.order_id = i.order_id AND NOT first_line.is_cancelled
        JOIN order_items second_line ON second_line.order_id = i.order_id
          AND second_line.menu_item_id > first_line.menu_item_id AND NOT second_line.is_cancelled
        JOIN menu_items first_item ON first_item.id = first_line.menu_item_id
        JOIN menu_items second_item ON second_item.id = second_line.menu_item_id
        WHERE i.billed_at >= now() - interval '30 days'
        GROUP BY first_item.name, second_item.name
        ORDER BY orders DESC, first ASC, second ASC
        LIMIT 5
      `,
      sql<{ method: PaymentMethod; earnings: string | number; bills: number }[]>`
        SELECT payment_method AS method, sum(grand_total) AS earnings, count(*)::int AS bills
        FROM invoices
        WHERE (billed_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date
        GROUP BY payment_method
        ORDER BY earnings DESC
      `,
    ]);
    const today = todayRows[0];
    return success({
      today: {
        earnings: Number(today?.earnings ?? 0),
        bills: Number(today?.bills ?? 0),
        dishesSold: Number(today?.dishes_sold ?? 0),
        averageBill: Number(today?.average_bill ?? 0),
      },
      weekly: weeklyRows.map((row) => ({ day: row.day, earnings: Number(row.earnings), bills: Number(row.bills), dishesSold: Number(row.dishes_sold) })),
      topDishes: topDishRows.map((row) => ({ name: row.name, category: row.category, quantity: Number(row.quantity), earnings: Number(row.earnings) })),
      topCategories: topCategoryRows.map((row) => ({ category: row.category, quantity: Number(row.quantity) })),
      combos: comboRows,
      paymentMix: paymentRows.map((row) => ({ method: row.method, earnings: Number(row.earnings), bills: Number(row.bills) })),
    });
  } catch (error) { return failure(messageOf(error, "Could not load analysis.")); }
}

export async function loadInvoice(invoiceIdInput: string): Promise<ActionResult<InvoiceView>> {
  const auth = await authorized(STAFF_ROLES);
  if (auth.error) return failure(auth.error);
  if (!UUID_PATTERN.test(invoiceIdInput)) return failure("Invoice not found.");
  try {
    const [invoice] = await sql<{
      id: string; order_id: string; invoice_number: string; billed_at: string; subtotal: string | number;
      grand_total: string | number; payment_method: PaymentMethod; table_number: string | null;
    }[]>`
      SELECT i.id, i.order_id, i.invoice_number, i.billed_at, i.subtotal, i.grand_total,
             i.payment_method, ct.table_number
      FROM invoices i
      JOIN orders o ON o.id = i.order_id
      LEFT JOIN cafe_tables ct ON ct.id = o.table_id
      WHERE i.id = ${invoiceIdInput}::uuid
      LIMIT 1
    `;
    if (!invoice) return failure("Invoice not found.");
    const rawLines = await sql<{ name: string; quantity: number; unit_price: string | number }[]>`
      SELECT mi.name, oi.quantity, oi.unit_price
      FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id
      WHERE oi.order_id = ${invoice.order_id}::uuid AND NOT oi.is_cancelled
      ORDER BY oi.created_at
    `;
    return success({
      id: invoice.id,
      invoice_number: invoice.invoice_number,
      billed_at: invoice.billed_at,
      subtotal: Number(invoice.subtotal),
      grand_total: Number(invoice.grand_total),
      payment_method: invoice.payment_method,
      table_number: invoice.table_number,
      lines: rawLines.map((line) => ({ name: line.name, quantity: Number(line.quantity), amount: Number(line.unit_price) * Number(line.quantity) })),
    });
  } catch (error) { return failure(messageOf(error, "Could not load receipt.")); }
}
