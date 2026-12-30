"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, BarChart3, Check, ChevronRight, CircleHelp, Menu, MoreHorizontal, Plus, Search, X } from "lucide-react";
import {
  addMenuItem,
  cancelOrderLine,
  finalizeOrder,
  startOrder,
  updateOrderLine,
  updateOrderQuantity,
} from "@/app/actions";
import type { ActionResult } from "@/app/actions";
import { LogoutButton } from "@/components/logout-button";
import { rupees, type MenuItem, type Order, type OrderLine, type PaymentMethod, type PosBootstrap, type Role, type Zone } from "@/lib/types";

type Props = { initialData: PosBootstrap; staffName: string; role: Role };
type Sheet = "category" | "search" | "order" | "bill" | "edit" | "cancel" | null;
type PolledTable = { id: number; table_number: string; zone: Zone; status: "AVAILABLE" | "OCCUPIED"; has_open_order: boolean; open_order_id: string | null; open_order_created_at: string | null };
type TablesResponse = { tables: PolledTable[]; takeawayOrderId: string | null; takeawayCreatedAt: string | null };
type PolledLine = OrderLine & { name: string; display_code: string | null; category: string };
type OrderResponse = { orderId: string; items: PolledLine[]; total: number };

function unwrap<T>(result: ActionResult<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

export function PosScreen({ initialData, staffName, role }: Props) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [zone, setZone] = useState<Zone | "TAKEAWAY">("INNER");
  const [selectedTableId, setSelectedTableId] = useState(initialData.tables.find((table) => table.zone === "INNER")?.id ?? 0);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [editLine, setEditLine] = useState<OrderLine | null>(null);
  const [cancelLineId, setCancelLineId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [phone, setPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [toast, setToast] = useState("");
  const [busy, startTransition] = useTransition();
  const [tablesReconnecting, setTablesReconnecting] = useState(false);
  const [orderReconnecting, setOrderReconnecting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addedId, setAddedId] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnecting = tablesReconnecting || orderReconnecting;

  const tables = useMemo(() => data.tables.filter((table) => zone !== "TAKEAWAY" && table.zone === zone).sort((a, b) => Number(a.table_number) - Number(b.table_number)), [data.tables, zone]);
  const selectedTable = data.tables.find((table) => table.id === selectedTableId);
  const activeOrder = zone === "TAKEAWAY"
    ? data.orders.find((order) => order.order_type === "TAKEAWAY")
    : data.orders.find((order) => order.table_id === selectedTableId && order.order_type === "DINE_IN");
  const activeLines = activeOrder ? data.items.filter((line) => line.order_id === activeOrder.id && !line.is_cancelled) : [];
  const itemCount = activeLines.reduce((sum, line) => sum + Number(line.quantity), 0);
  const total = activeLines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.unit_price), 0);
  const openTakeaway = data.orders.find((order) => order.order_type === "TAKEAWAY");
  const pageLabel = zone === "TAKEAWAY" ? "Takeaway" : `Table ${selectedTable?.table_number ?? "—"}`;
  const availableCategories = [...new Set(data.menu.filter((item) => item.is_available).map((item) => item.category.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const categoryItems = data.menu.filter((item) => item.category === category && item.is_available).sort((a, b) => a.sort_order - b.sort_order);
  const searchResults = data.menu.filter((item) => item.is_available && (
    item.name.toLowerCase().includes(search.trim().toLowerCase()) ||
    (item.display_code ?? "").toLowerCase().includes(search.trim().toLowerCase()) ||
    String(item.id) === search.trim()
  )).slice(0, 40);

  const refreshTables = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/pos/tables", { cache: "no-store", signal });
    const body = await response.json() as TablesResponse & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load tables.");
    setData((previous) => {
      const orders: Order[] = body.tables.flatMap((table) => table.open_order_id ? [{
        id: table.open_order_id,
        table_id: table.id,
        order_type: "DINE_IN" as const,
        status: "OPEN" as const,
        created_at: table.open_order_created_at ?? new Date().toISOString(),
      }] : []);
      if (body.takeawayOrderId) orders.push({
        id: body.takeawayOrderId,
        table_id: null,
        order_type: "TAKEAWAY",
        status: "OPEN",
        created_at: body.takeawayCreatedAt ?? new Date().toISOString(),
      });
      return { ...previous, tables: body.tables.map(({ id, table_number, zone, status }) => ({ id, table_number, zone, status })), orders };
    });
  }, []);

  const refreshOrder = useCallback(async (orderId: string, signal?: AbortSignal) => {
    const response = await fetch(`/api/pos/order/${encodeURIComponent(orderId)}`, { cache: "no-store", signal });
    const body = await response.json() as OrderResponse & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load order.");
    setData((previous) => {
      const knownMenu = new Map(previous.menu.map((item) => [item.id, item]));
      const items: OrderLine[] = body.items.map((line) => ({
        ...line,
        quantity: Number(line.quantity),
        unit_price: Number(line.unit_price),
        menu_item: knownMenu.get(line.menu_item_id) ?? {
          id: line.menu_item_id, display_code: line.display_code, category: line.category, name: line.name,
          price: Number(line.unit_price), is_available: true, sort_order: 0,
        },
      }));
      return { ...previous, items: [...previous.items.filter((line) => line.order_id !== orderId), ...items] };
    });
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    const schedule = (delay: number) => { if (!stopped && !document.hidden) timer = setTimeout(poll, delay); };
    async function poll() {
      if (stopped || document.hidden) return;
      controller?.abort();
      const current = new AbortController(); controller = current;
      try {
        await refreshTables(current.signal);
        if (controller === current) setTablesReconnecting(false);
        if (controller === current) schedule(3000);
      } catch {
        if (current.signal.aborted || stopped) return;
        setTablesReconnecting(true);
        schedule(5000);
      }
    }
    const onVisibility = () => {
      if (document.hidden) { if (timer) clearTimeout(timer); controller?.abort(); controller = null; }
      else { if (timer) clearTimeout(timer); void poll(); }
    };
    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { stopped = true; if (timer) clearTimeout(timer); controller?.abort(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [refreshTables]);

  useEffect(() => {
    const orderId = activeOrder?.id;
    if (!orderId) { setOrderReconnecting(false); return; }
    const selectedOrderId = orderId;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    const schedule = (delay: number) => { if (!stopped && !document.hidden) timer = setTimeout(poll, delay); };
    async function poll() {
      if (stopped || document.hidden) return;
      controller?.abort();
      const current = new AbortController(); controller = current;
      try {
        await refreshOrder(selectedOrderId, current.signal);
        if (controller === current) setOrderReconnecting(false);
        if (controller === current) schedule(2000);
      } catch {
        if (current.signal.aborted || stopped) return;
        setOrderReconnecting(true);
        schedule(5000);
      }
    }
    const onVisibility = () => {
      if (document.hidden) { if (timer) clearTimeout(timer); controller?.abort(); controller = null; }
      else { if (timer) clearTimeout(timer); void poll(); }
    };
    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { stopped = true; if (timer) clearTimeout(timer); controller?.abort(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [activeOrder?.id, refreshOrder]);

  useEffect(() => {
    if (sheet === "search") window.setTimeout(() => searchRef.current?.focus(), 80);
  }, [sheet]);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2400);
  }

  function changeZone(next: Zone | "TAKEAWAY") {
    setZone(next);
    if (next !== "TAKEAWAY") {
      const first = data.tables.filter((table) => table.zone === next).sort((a, b) => Number(a.table_number) - Number(b.table_number))[0];
      if (first) setSelectedTableId(first.id);
    }
  }

  async function ensureOrder() {
    if (activeOrder) return activeOrder.id;
    const orderType = zone === "TAKEAWAY" ? "TAKEAWAY" : "DINE_IN";
    const tableId = zone === "TAKEAWAY" ? null : selectedTableId;
    const id = unwrap(await startOrder(orderType, tableId));
    const newOrder: Order = { id, table_id: tableId, order_type: orderType, status: "OPEN", created_at: new Date().toISOString() };
    setData((previous) => ({ ...previous, orders: [...previous.orders.filter((order) => order.id !== id), newOrder] }));
    await refreshTables();
    return id;
  }

  async function addItem(item: MenuItem) {
    try {
      const orderId = await ensureOrder();
      unwrap(await addMenuItem(orderId, item.id));
      await refreshOrder(orderId);
      setAddedId(item.id);
      window.setTimeout(() => setAddedId((current) => current === item.id ? null : current), 900);
    } catch (error) { showToast(error instanceof Error ? error.message : "Could not add item."); }
  }

  async function changeQty(line: OrderLine, next: number) {
    if (next < 1) return;
    try { unwrap(await updateOrderQuantity(line.id, next)); await refreshOrder(line.order_id); }
    catch (error) { showToast(error instanceof Error ? error.message : "Could not update quantity."); }
  }

  function run(action: () => Promise<void>, failure: string) {
    startTransition(async () => {
      try { await action(); }
      catch (error) { showToast(error instanceof Error ? error.message : failure); }
    });
  }

  function openEdit(line: OrderLine) {
    setEditLine(line); setQuantity(String(line.quantity)); setNotes(line.notes ?? ""); setSheet("edit");
  }

  async function saveEdit() {
    if (!editLine) return;
    const parsed = Number(quantity);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99) { showToast("Enter a quantity from 1 to 99."); return; }
    unwrap(await updateOrderLine(editLine.id, parsed, notes));
    await refreshOrder(editLine.order_id); setSheet("order");
  }

  async function submitBill() {
    if (!activeOrder || !payment) return;
    const id = unwrap(await finalizeOrder(activeOrder.id, payment, phone, customerName));
    await refreshTables();
    showToast("Billed ✓");
    setSheet(null);
    router.push(`/print/${id}`);
  }

  async function confirmCancel() {
    if (!cancelLineId) return;
    const cancelled = unwrap(await cancelOrderLine(cancelLineId));
    if (!cancelled) showToast("Kitchen has started — cannot cancel. Ask manager.");
    if (activeOrder) await refreshOrder(activeOrder.id);
    setSheet("order");
  }

  return (
    <main className="safe-top flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-paper">
      <header className="z-10 flex h-[58px] shrink-0 items-center gap-2 border-b border-line bg-paper px-3">
        <button onClick={() => setMenuOpen((value) => !value)} aria-label="Open staff menu" className="flex h-11 w-11 items-center justify-center rounded-2xl text-ink active:bg-stone-200"><Menu size={22} /></button>
        <div className="min-w-0 flex-1"><div className="text-[10px] font-bold uppercase tracking-[.16em] text-accent">Crave Junction</div><div className="truncate text-base font-extrabold leading-tight">{pageLabel}</div></div>
        <button onClick={() => { setSearch(""); setSheet("search"); }} aria-label="Search menu" className="flex h-11 w-11 items-center justify-center rounded-2xl active:bg-stone-200"><Search size={21} /></button>
        <button onClick={() => setMenuOpen((value) => !value)} aria-label="More options" className="flex h-11 w-11 items-center justify-center rounded-2xl active:bg-stone-200"><MoreHorizontal size={22} /></button>
      </header>

      {menuOpen && <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)}><div className="absolute left-3 top-[calc(env(safe-area-inset-top)+54px)] w-64 rounded-2xl border border-line bg-white p-2 shadow-lift" onClick={(event) => event.stopPropagation()}>
        <p className="px-3 pb-2 pt-1 text-xs font-bold uppercase tracking-wider text-stone-400">Signed in as {staffName}</p>
        {role === "ADMIN" && <Link href="/analysis" onClick={() => setMenuOpen(false)} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-bold text-ink active:bg-stone-100"><BarChart3 size={18} /> Analysis</Link>}
        <LogoutButton className="flex h-12 w-full items-center rounded-xl px-3 text-left text-sm font-bold text-red-700 active:bg-red-50" />
      </div></div>}

      <div className="grid h-12 shrink-0 grid-cols-3 gap-1 border-b border-line bg-white px-3 py-1.5" role="tablist" aria-label="Order area">
        {(["INNER", "OUTER", "TAKEAWAY"] as const).map((item) => <button key={item} role="tab" aria-selected={zone === item} onClick={() => changeZone(item)} className={`min-h-11 rounded-xl text-sm font-bold transition ${zone === item ? "bg-ink text-white" : "text-stone-500 active:bg-stone-100"}`}>{item === "INNER" ? "Inner" : item === "OUTER" ? "Outer" : "Takeaway"}</button>)}
      </div>

      <div className="h-[76px] shrink-0 border-b border-line bg-white px-3 py-2">
        {zone === "TAKEAWAY" ? (
          openTakeaway ? <button onClick={() => showToast("Current takeaway selected")} className="flex h-14 min-w-[92px] items-center justify-center rounded-2xl bg-accent px-4 text-sm font-extrabold text-white">Takeaway <span className="ml-2 h-2 w-2 rounded-full bg-white" /></button>
            : <button onClick={() => run(async () => { await ensureOrder(); showToast("Takeaway started"); }, "Could not start takeaway")} className="flex h-14 items-center gap-2 rounded-2xl border border-dashed border-accent px-4 text-sm font-bold text-accent"><Plus size={18} /> Start New Takeaway</button>
        ) : <div className="scrollbar-none flex h-full items-center gap-2 overflow-x-auto">
          {tables.map((table) => {
            const occupied = data.orders.some((order) => order.order_type === "DINE_IN" && order.table_id === table.id);
            const selected = table.id === selectedTableId;
            return <button key={table.id} onClick={() => setSelectedTableId(table.id)} aria-label={`Table ${table.table_number}${occupied ? ", has open order" : ""}`} aria-pressed={selected} className={`relative flex h-14 min-w-14 shrink-0 items-center justify-center rounded-2xl border text-base font-extrabold transition ${selected ? "border-ink bg-ink text-white" : "border-line bg-paper text-ink active:bg-stone-200"}`}>
              {table.table_number}{occupied && <span className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${selected ? "bg-[#ffcf61]" : "bg-accent"}`} />}
            </button>;
          })}
        </div>}
      </div>

      {reconnecting && <div className="shrink-0 bg-amber-100 px-4 py-2 text-center text-xs font-semibold text-amber-900">Reconnecting…</div>}

      <section className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-3" aria-label="Menu categories">
        <div className="mb-3 flex items-end justify-between px-1"><div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-stone-400">Menu</p><h2 className="text-lg font-extrabold">Pick a category</h2></div><span className="text-xs font-semibold text-stone-400">{data.menu.length} dishes</span></div>
        {availableCategories.length ? <div className="grid grid-cols-2 gap-3">
          {availableCategories.map((name, index) => <button key={name} onClick={() => { setCategory(name); setSheet("category"); }} className={`flex min-h-[96px] flex-col items-start justify-between rounded-[22px] border border-line p-4 text-left transition active:scale-[.98] ${index % 4 === 0 ? "bg-[#fff2df]" : index % 4 === 1 ? "bg-[#edf4ee]" : index % 4 === 2 ? "bg-white" : "bg-[#f0edff]"}`}>
            <span className="text-xl font-black tracking-tight">{name}</span><span className="text-xs font-semibold text-stone-500">{data.menu.filter((menuItem) => menuItem.category === name).length} items <ChevronRight className="ml-1 inline" size={14} /></span>
          </button>)}
        </div> : <div className="mt-16 rounded-3xl border border-dashed border-line bg-white p-6 text-center"><CircleHelp className="mx-auto mb-3 text-stone-300" /><p className="font-bold">Menu is empty</p><p className="mt-1 text-sm text-stone-500">Run the setup SQL in Postgres to add the sample menu.</p></div>}
      </section>

      {sheet !== "order" && <footer className="safe-bottom z-10 shrink-0 border-t border-line bg-white px-3 pt-3">
        <div className="flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-extrabold">{pageLabel} <span className="font-medium text-stone-400">· {itemCount} items</span></p><p className="text-sm font-semibold text-stone-500">{rupees(total)}</p></div><button onClick={() => setSheet("order")} className="flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-accent px-4 text-sm font-extrabold text-white shadow-sm">View order <ChevronRight size={17} /></button></div>
      </footer>}

      {sheet === "category" && <div className="fixed inset-0 z-40 flex flex-col bg-paper safe-top" role="dialog" aria-modal="true" aria-label={`${category} menu`}>
        <div className="flex h-[60px] shrink-0 items-center gap-2 border-b border-line bg-white px-3"><button onClick={() => setSheet(null)} aria-label="Close category" className="flex h-11 w-11 items-center justify-center rounded-2xl active:bg-stone-100"><X /></button><div className="flex-1"><p className="text-[10px] font-bold uppercase tracking-[.17em] text-accent">Category</p><h2 className="text-lg font-extrabold">{category}</h2></div><span className="pr-1 text-xs font-semibold text-stone-400">{categoryItems.length} dishes</span></div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {categoryItems.map((item) => <button key={item.id} onClick={() => void addItem(item)} className="flex min-h-[68px] w-full items-center gap-3 border-b border-line bg-white px-4 text-left active:bg-orange-50">
            <span className="w-10 shrink-0 rounded-lg bg-paper px-1 py-1 text-center text-[11px] font-black text-stone-500">{item.display_code ?? item.id}</span><span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold">{item.name}</span>{addedId === item.id && <span className="text-xs font-bold text-moss">Added ✓</span>}</span><span className="shrink-0 text-sm font-extrabold">{rupees(item.price)}</span><span className={`ml-1 flex h-9 w-9 items-center justify-center rounded-xl ${addedId === item.id ? "bg-moss text-white" : "bg-paper text-ink"}`}>{addedId === item.id ? <Check size={17} /> : <Plus size={17} />}</span>
          </button>)}
          {!categoryItems.length && <p className="p-8 text-center text-sm text-stone-500">No available dishes in this category.</p>}
        </div>
        <div className="safe-bottom flex shrink-0 items-center justify-between border-t border-line bg-white px-4 pt-3"><div><p className="text-xs text-stone-500">{pageLabel} · {itemCount} items</p><p className="font-extrabold">{rupees(total)}</p></div><button onClick={() => setSheet("order")} className="flex h-11 items-center gap-1 rounded-xl bg-ink px-4 text-sm font-bold text-white">View order <ChevronRight size={16} /></button></div>
      </div>}

      {sheet === "search" && <div className="fixed inset-0 z-40 flex flex-col bg-paper safe-top" role="dialog" aria-modal="true" aria-label="Search menu">
        <div className="flex h-[62px] shrink-0 items-center gap-2 border-b border-line bg-white px-3"><button onClick={() => setSheet(null)} aria-label="Close search" className="flex h-11 w-11 items-center justify-center rounded-2xl active:bg-stone-100"><X /></button><div className="relative flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={19} /><input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Dish name or code" className="h-12 w-full rounded-2xl bg-paper pl-10 pr-3 text-base outline-none focus:ring-2 focus:ring-accent/30" /></div></div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {search.trim() ? searchResults.map((item) => <button key={item.id} onClick={() => void addItem(item)} className="flex min-h-[64px] w-full items-center gap-3 border-b border-line bg-white px-4 text-left active:bg-orange-50"><span className="w-10 shrink-0 text-center text-xs font-black text-stone-500">{item.display_code ?? item.id}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{item.name}</span><span className="text-xs text-stone-400">{item.category}</span></span><span className="font-extrabold">{rupees(item.price)}</span><span className="ml-1 flex h-9 w-9 items-center justify-center rounded-xl bg-paper"><Plus size={17} /></span></button>) : <div className="flex h-full flex-col items-center justify-center px-8 text-center text-stone-400"><Search size={34} /><p className="mt-3 font-bold text-stone-600">Find a dish fast</p><p className="mt-1 text-sm">Search by dish name, menu code, or item ID.</p></div>}
          {!!search.trim() && !searchResults.length && <p className="p-8 text-center text-sm text-stone-500">No dishes match “{search}”.</p>}
        </div>
        <div className="safe-bottom flex shrink-0 items-center justify-between border-t border-line bg-white px-4 pt-3"><div><p className="text-xs text-stone-500">{pageLabel} · {itemCount} items</p><p className="font-extrabold">{rupees(total)}</p></div><button onClick={() => setSheet("order")} className="flex h-11 items-center gap-1 rounded-xl bg-ink px-4 text-sm font-bold text-white">View order <ChevronRight size={16} /></button></div>
      </div>}

      {sheet === "order" && <div className="fixed inset-0 z-50 flex flex-col bg-paper safe-top" role="dialog" aria-modal="true" aria-label="Order details">
        <div className="flex h-[60px] shrink-0 items-center gap-2 border-b border-line bg-white px-3"><button onClick={() => setSheet(null)} aria-label="Back to menu" className="flex h-11 w-11 items-center justify-center rounded-2xl active:bg-stone-100"><ArrowLeft /></button><div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[.17em] text-accent">Current order</p><h2 className="truncate text-lg font-extrabold">Order — {pageLabel}</h2></div><span className="rounded-xl bg-paper px-3 py-2 text-xs font-bold">{itemCount} items</span></div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {activeLines.length ? activeLines.map((line) => {
            const menuItem = data.menu.find((item) => item.id === line.menu_item_id);
            const locked = line.kot_status !== "PENDING";
            return <article key={line.id} className="border-b border-line bg-white px-4 py-3">
              <div className="flex items-start gap-2"><span className="mt-0.5 w-9 shrink-0 text-[10px] font-black text-stone-400">{menuItem?.display_code ?? "—"}</span><div className="min-w-0 flex-1"><p className="text-[15px] font-extrabold leading-5">{menuItem?.name ?? "Menu item"} <span className="whitespace-nowrap text-stone-400">×{line.quantity}</span></p><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-bold text-stone-600">{rupees(Number(line.unit_price) * line.quantity)}</span><div className="flex items-center gap-1"><button disabled={line.quantity <= 1} onClick={() => void changeQty(line, line.quantity - 1)} aria-label="Decrease quantity" className="flex h-11 w-11 items-center justify-center rounded-xl border border-line font-bold disabled:opacity-30">−</button><button onClick={() => void changeQty(line, line.quantity + 1)} aria-label="Increase quantity" className="flex h-11 w-11 items-center justify-center rounded-xl border border-line font-bold">+</button><button onClick={() => openEdit(line)} aria-label="Edit line notes and quantity" className="flex h-11 w-11 items-center justify-center rounded-xl border border-line text-sm font-bold">✎</button><button disabled={locked} title={locked ? "Kitchen has started — cannot cancel. Ask manager." : "Cancel item"} onClick={() => { setCancelLineId(line.id); setSheet("cancel"); }} aria-label={locked ? "Kitchen has started, item cannot be cancelled" : "Cancel item"} className="flex h-11 w-11 items-center justify-center rounded-xl border border-line text-red-600 disabled:cursor-not-allowed disabled:opacity-35">✕</button></div></div>
                <div className="mt-2 flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${line.kot_status === "PENDING" ? "bg-amber-400" : line.kot_status === "PREPARING" ? "bg-orange-500" : "bg-moss"}`} /><span className="text-xs font-bold text-stone-500">{line.kot_status.charAt(0) + line.kot_status.slice(1).toLowerCase()}</span>{line.notes && <span className="truncate text-xs text-stone-400">· {line.notes}</span>}</div>
                {locked && <p className="mt-1 text-[11px] font-semibold text-stone-400">Kitchen has started — ask manager to cancel.</p>}
              </div></div></article>;
          }) : <div className="flex h-full flex-col items-center justify-center px-8 text-center"><div className="mb-3 flex h-16 w-16 items-center justify-center rounded-3xl bg-white text-stone-300"><CircleHelp size={32} /></div><p className="font-extrabold">No items yet</p><p className="mt-1 text-sm text-stone-500">Go back and add dishes to this order.</p><button onClick={() => setSheet(null)} className="mt-5 h-11 rounded-xl bg-ink px-5 text-sm font-bold text-white">Back to menu</button></div>}
        </div>
        <div className="safe-bottom shrink-0 border-t border-line bg-white px-4 pt-3"><div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-wider text-stone-400">Total</span><span className="text-xl font-black">{rupees(total)}</span></div><div className="grid grid-cols-2 gap-3"><button disabled={!activeOrder || !activeLines.length} onClick={() => showToast("Sent to kitchen")} className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-line text-sm font-extrabold disabled:opacity-40"><Check size={17} /> Send KOT</button><button disabled={!activeOrder || !activeLines.length} onClick={() => { setPayment(null); setSheet("bill"); }} className="h-12 rounded-2xl bg-accent text-sm font-extrabold text-white disabled:opacity-40">Bill</button></div></div>
      </div>}

      {sheet === "edit" && editLine && <div className="fixed inset-0 z-[60] flex items-end bg-ink/35" role="dialog" aria-modal="true" aria-label="Edit item"><div className="safe-bottom max-h-[100dvh] w-full overflow-y-auto rounded-t-[28px] bg-white px-5 pb-4 pt-5 shadow-lift">
        <div className="mb-5 flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-widest text-accent">Edit line</p><h3 className="text-lg font-extrabold">{data.menu.find((item) => item.id === editLine.menu_item_id)?.name}</h3></div><button onClick={() => setSheet("order")} aria-label="Close edit" className="flex h-11 w-11 items-center justify-center rounded-xl bg-paper"><X /></button></div>
        <label className="block text-sm font-bold">Quantity<input type="number" min="1" max="99" value={quantity} onChange={(event) => setQuantity(event.target.value)} onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })} className="mt-2 h-14 w-full rounded-2xl border border-line px-4 text-base outline-none focus:border-accent" /></label>
        <label className="mt-4 block text-sm font-bold">Kitchen notes <span className="font-normal text-stone-400">(optional)</span><textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })} placeholder="No onions, extra spicy…" className="mt-2 w-full resize-none rounded-2xl border border-line px-4 py-3 text-base outline-none focus:border-accent" /></label>
        <div className="mt-4 grid grid-cols-2 gap-3"><button onClick={() => setSheet("order")} className="h-12 rounded-2xl border border-line font-bold">Cancel</button><button disabled={busy} onClick={() => run(saveEdit, "Could not save item.")} className="h-12 rounded-2xl bg-ink font-bold text-white disabled:opacity-50">Save changes</button></div>
      </div></div>}

      {sheet === "cancel" && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/45 px-5" role="dialog" aria-modal="true" aria-label="Confirm cancellation"><div className="w-full max-w-sm rounded-[26px] bg-white p-5 shadow-lift"><div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-700"><X /></div><h3 className="text-lg font-extrabold">Cancel this item?</h3><p className="mt-2 text-sm leading-6 text-stone-500">It will be removed from the total. The kitchen can only cancel items that are still pending.</p><div className="mt-5 grid grid-cols-2 gap-3"><button onClick={() => setSheet("order")} className="h-12 rounded-2xl border border-line font-bold">Keep item</button><button disabled={busy} onClick={() => run(confirmCancel, "Could not cancel item.")} className="h-12 rounded-2xl bg-red-600 font-bold text-white disabled:opacity-50">Cancel item</button></div></div></div>}

      {sheet === "bill" && <div className="fixed inset-0 z-[60] flex items-end bg-ink/40" role="dialog" aria-modal="true" aria-label="Bill and payment"><div className="safe-bottom max-h-[100dvh] w-full overflow-y-auto rounded-t-[28px] bg-white px-5 pb-4 pt-4 shadow-lift">
        <div className="mb-4 flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-widest text-accent">Close order</p><h3 className="text-xl font-extrabold">Bill — {pageLabel}</h3></div><button onClick={() => setSheet("order")} aria-label="Close bill" className="flex h-11 w-11 items-center justify-center rounded-xl bg-paper"><X /></button></div>
        <div className="mb-5 flex items-end justify-between rounded-2xl bg-paper p-4"><span className="text-sm font-semibold text-stone-500">Total</span><span className="text-3xl font-black tracking-tight">{rupees(total)}</span></div>
        <p className="mb-2 text-sm font-bold">Payment</p><div className="grid grid-cols-3 gap-2">{(["UPI", "CASH", "CARD"] as const).map((method) => <button key={method} onClick={() => setPayment(method)} aria-pressed={payment === method} className={`h-16 rounded-2xl border text-sm font-black transition ${payment === method ? "border-accent bg-accent text-white" : "border-line bg-white active:bg-paper"}`}>{method}</button>)}</div>
        <label className="mt-4 block text-sm font-bold">Phone <span className="font-normal text-stone-400">(optional)</span><input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })} className="mt-2 h-14 w-full rounded-2xl border border-line px-4 text-base outline-none focus:border-accent" /></label>
        <label className="mt-3 block text-sm font-bold">Name <span className="font-normal text-stone-400">(optional)</span><input type="text" autoComplete="name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })} className="mt-2 h-14 w-full rounded-2xl border border-line px-4 text-base outline-none focus:border-accent" /></label>
        <button disabled={!payment || busy} onClick={() => run(submitBill, "Could not complete bill.")} className="mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-ink text-base font-extrabold text-white disabled:opacity-40"><Check size={19} /> Confirm &amp; Print</button>
      </div></div>}

      {toast && <div role="status" className="fixed bottom-[calc(92px+env(safe-area-inset-bottom))] left-1/2 z-[90] -translate-x-1/2 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white shadow-lift">{toast}</div>}
    </main>
  );
}
