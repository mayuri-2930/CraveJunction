"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Check, ChefHat, Volume2, VolumeX } from "lucide-react";
import { acceptKitchenOrder, markKitchenItemReady, markKitchenOrderReady } from "@/app/actions";
import { LogoutButton } from "@/components/logout-button";
import type { ActionResult } from "@/app/actions";
import type { KitchenOrder } from "@/lib/types";

type Props = { initialOrders: KitchenOrder[]; staffName: string };
type QueueCard = Omit<KitchenOrder, "id"> & { order_id: string };

function unwrap<T>(result: ActionResult<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

export function KitchenScreen({ initialOrders, staffName }: Props) {
  const [orders, setOrders] = useState(initialOrders);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [toast, setToast] = useState("");
  const [busy, startTransition] = useTransition();
  const [now, setNow] = useState(Date.now());
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousItemIds = useRef(new Set(initialOrders.flatMap((order) => order.items.map((item) => item.id))));

  const playDing = useCallback(async () => {
    if (!soundEnabled) return;
    try {
      const context = audioRef.current ?? new AudioContext();
      audioRef.current = context;
      if (context.state === "suspended") await context.resume();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(880, context.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(1320, context.currentTime + 0.13);
      gain.gain.setValueAtTime(0.001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.16, context.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.42);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(); oscillator.stop(context.currentTime + 0.44);
    } catch { /* sound is optional */ }
  }, [soundEnabled]);

  useEffect(() => {
    setSoundEnabled(window.localStorage.getItem("crave-kitchen-sound") === "on");
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(tick);
  }, []);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/kitchen/queue", { cache: "no-store", signal });
    const body = await response.json() as { cards?: QueueCard[]; error?: string };
    if (!response.ok || !body.cards) throw new Error(body.error ?? "Could not load kitchen queue.");
    const nextOrders = body.cards.map((card) => ({ id: card.order_id, table_number: card.table_number, created_at: card.created_at, items: card.items }));
    const nextIds = new Set(nextOrders.flatMap((order) => order.items.map((item) => item.id)));
    const newIds = [...nextIds].filter((id) => !previousItemIds.current.has(id));
    previousItemIds.current = nextIds;
    if (newIds.length) {
      newIds.forEach(() => { void playDing(); });
      if ("vibrate" in navigator) navigator.vibrate([200, 100, 200]);
    }
    setOrders(nextOrders);
  }, [playDing]);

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
        await refresh(current.signal);
        if (controller === current) setReconnecting(false);
        if (controller === current) schedule(2000);
      } catch {
        if (current.signal.aborted || stopped) return;
        setReconnecting(true);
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
  }, [refresh]);

  useEffect(() => {
    let active = true;
    async function acquireWakeLock() {
      if (!("wakeLock" in navigator)) return;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (active) wakeLockRef.current = lock;
        else await lock.release();
      } catch { /* wake lock is best effort */ }
    }
    void acquireWakeLock();
    const onVisibility = () => { if (document.visibilityState === "visible") void acquireWakeLock(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { active = false; document.removeEventListener("visibilitychange", onVisibility); void wakeLockRef.current?.release(); };
  }, []);

  async function enableSound() {
    try {
      audioRef.current = new AudioContext();
      await audioRef.current.resume();
      window.localStorage.setItem("crave-kitchen-sound", "on");
      setSoundEnabled(true);
      await playDing();
      showToast("Sound enabled");
    } catch { showToast("Sound is unavailable in this browser."); }
  }

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2200);
  }

  function run(action: () => Promise<ActionResult<null>>, message: string) {
    startTransition(async () => {
      try { unwrap(await action()); await refresh(); setReconnecting(false); }
      catch (error) { showToast(error instanceof Error ? error.message : message); }
    });
  }

  function elapsed(date: string) {
    const minutes = Math.max(0, Math.floor((now - new Date(date).getTime()) / 60_000));
    if (minutes < 1) return "now";
    if (minutes < 60) return `${minutes}m ago`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m ago`;
  }

  return <main className="safe-top flex h-[100dvh] flex-col overflow-hidden bg-[#f2f1eb]">
    <header className="flex h-[64px] shrink-0 items-center gap-3 border-b border-line bg-white px-4">
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ink text-white"><ChefHat size={23} /></div>
      <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[.18em] text-accent">Crave Junction</p><h1 className="text-lg font-black">Kitchen tickets</h1></div>
      <button onClick={soundEnabled ? () => { window.localStorage.setItem("crave-kitchen-sound", "off"); setSoundEnabled(false); } : enableSound} aria-label={soundEnabled ? "Disable sound" : "Enable sound"} className={`flex h-11 w-11 items-center justify-center rounded-2xl ${soundEnabled ? "bg-moss text-white" : "bg-paper text-ink"}`}>{soundEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}</button>
      <LogoutButton label="Log out" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-paper text-ink" />
    </header>
    {!soundEnabled && <button onClick={enableSound} className="flex min-h-11 shrink-0 items-center justify-center gap-2 bg-amber-100 px-4 text-sm font-bold text-amber-950">Tap to enable new order sound <Volume2 size={17} /></button>}
    {reconnecting && <div className="shrink-0 bg-red-100 px-4 py-2 text-center text-xs font-bold text-red-800">Reconnecting to live orders…</div>}
    <div className="flex shrink-0 items-center justify-between px-4 py-3"><p className="text-sm font-bold text-stone-600">Open orders <span className="ml-1 rounded-full bg-white px-2 py-1 text-xs text-ink">{orders.length}</span></p><span className="text-xs font-medium text-stone-400">Hi, {staffName}</span></div>
    <section className="min-h-0 flex-1 overflow-y-auto px-3 pb-5 sm:px-5">
      <div className="mx-auto flex max-w-[680px] flex-col gap-3">
        {orders.map((order) => {
          const isPreparing = order.items.some((item) => item.kot_status === "PREPARING");
          const isPending = order.items.some((item) => item.kot_status === "PENDING");
          return <article key={order.id} className="overflow-hidden rounded-[24px] border border-line bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-line px-4 py-3"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-stone-400">Order</p><h2 className="text-xl font-black">{order.table_number ? `TABLE ${order.table_number}` : "TAKEAWAY"}</h2></div><div className="text-right"><p className={`text-xs font-black uppercase tracking-wider ${isPreparing ? "text-accent" : "text-moss"}`}>{isPreparing ? "🔥 Preparing" : "● Pending"}</p><p className="mt-1 flex items-center justify-end gap-1 text-xs font-medium text-stone-400">{elapsed(order.created_at)}</p></div></div>
            <div className="divide-y divide-stone-100 px-4">
              {order.items.map((item) => <button key={item.id} disabled={!isPreparing || item.kot_status !== "PREPARING" || busy} onClick={() => run(() => markKitchenItemReady(item.id), "Could not update item.")} className={`flex min-h-[58px] w-full items-center gap-3 py-3 text-left ${isPreparing && item.kot_status === "PREPARING" ? "active:bg-green-50" : "cursor-default"}`}>
                {isPreparing && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-moss text-moss">{item.kot_status === "READY" ? <Check size={17} /> : null}</span>}
                <span className="min-w-0 flex-1"><span className="block text-[16px] font-bold leading-5">{item.quantity} × {item.name}</span>{item.notes && <span className="mt-1 block text-sm font-medium text-accent">Note: {item.notes}</span>}</span>
              </button>)}
            </div>
            <div className="border-t border-line p-3">
              {isPending && <button disabled={busy} onClick={() => run(() => acceptKitchenOrder(order.id), "Could not accept order.")} className="h-14 w-full rounded-2xl bg-moss text-sm font-black tracking-wide text-white disabled:opacity-50">ACCEPT ORDER</button>}
              {!isPending && isPreparing && <button disabled={busy} onClick={() => run(() => markKitchenOrderReady(order.id), "Could not mark order ready.")} className="h-14 w-full rounded-2xl bg-ink text-sm font-black tracking-wide text-white disabled:opacity-50">MARK ALL READY</button>}
            </div>
          </article>;
        })}
        {!orders.length && <div className="mt-10 rounded-[26px] border border-dashed border-stone-300 bg-white p-8 text-center"><div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#edf4ee] text-moss"><Check size={28} /></div><h2 className="mt-4 text-lg font-extrabold">All caught up</h2><p className="mt-1 text-sm text-stone-500">New orders will appear here automatically.</p></div>}
      </div>
    </section>
    {toast && <div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-ink px-4 py-3 text-sm font-bold text-white shadow-lift">{toast}</div>}
  </main>;
}
