import { getSession } from "@/lib/session";
import { LogoutButton } from "@/components/logout-button";

export default async function AdminPage() {
  const user = await getSession();
  return <main className="safe-top min-h-[100dvh] px-5 py-8"><section className="mx-auto max-w-xl rounded-[28px] border border-line bg-white p-6 shadow-sm"><p className="text-xs font-bold uppercase tracking-widest text-accent">Crave Junction</p><h1 className="mt-2 text-2xl font-black">Admin tools</h1><p className="mt-3 text-sm leading-6 text-stone-500">Menu management, reports, and inventory are planned for Phase 2.</p><p className="mt-5 rounded-2xl bg-paper p-4 text-sm font-semibold">Signed in as {user?.full_name ?? "Admin"}</p><div className="mt-4 flex gap-3"><a href="/pos" className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-ink text-sm font-bold text-white">Open POS</a><LogoutButton className="h-12 flex-1 rounded-2xl border border-line text-sm font-bold" /></div></section></main>;
}
