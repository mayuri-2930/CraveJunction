export type Role = "ADMIN" | "STAFF" | "KITCHEN";
export type Zone = "INNER" | "OUTER";
export type PaymentMethod = "UPI" | "CASH" | "CARD";
export type KotStatus = "PENDING" | "PREPARING" | "READY" | "SERVED";

export type SessionUser = { id: number; email: string; role: Role; full_name: string; exp: number };
export type CafeTable = { id: number; table_number: string; zone: Zone; status: "AVAILABLE" | "OCCUPIED" };
export type MenuItem = { id: number; display_code: string | null; category: string; name: string; price: number; is_available: boolean; sort_order: number };
export type Order = { id: string; table_id: number | null; order_type: "DINE_IN" | "TAKEAWAY"; status: "OPEN" | "COMPLETED" | "CANCELLED"; created_at: string };
export type OrderLine = { id: string; order_id: string; menu_item_id: number; quantity: number; unit_price: number; notes: string | null; kot_status: KotStatus; is_cancelled: boolean; created_at: string; menu_item?: MenuItem };
export type PosBootstrap = { menu: MenuItem[]; tables: CafeTable[]; orders: Order[]; items: OrderLine[] };
export type KitchenLine = Pick<OrderLine, "id" | "quantity" | "notes" | "kot_status" | "created_at"> & { name: string };
export type KitchenOrder = { id: string; table_number: string | null; created_at: string; items: KitchenLine[] };

export const rupees = (value: number | string) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
