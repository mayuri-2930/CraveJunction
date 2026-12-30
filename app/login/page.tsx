"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, ChefHat, Coffee } from "lucide-react";
import { selectRoleAction } from "@/app/actions";
import type { Role } from "@/lib/types";

const workspaces: { role: Role; title: string; description: string; icon: typeof Coffee }[] = [
  { role: "STAFF", title: "Counter", description: "Take orders and create bills", icon: Coffee },
  { role: "KITCHEN", title: "Kitchen", description: "View and update incoming orders", icon: ChefHat },
  { role: "ADMIN", title: "Admin", description: "Open the counter and view analysis", icon: BarChart3 },
];

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pendingRole, setPendingRole] = useState<Role | null>(null);
  const [pending, startTransition] = useTransition();

  function chooseRole(role: Role) {
    setError("");
    setPendingRole(role);
    startTransition(async () => {
      try {
        const result = await selectRoleAction(role);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        router.replace(result.data.redirectTo);
      } catch {
        setError("Could not open that workspace. Please try again.");
      } finally {
        setPendingRole(null);
      }
    });
  }

  return (
    <main className="safe-top flex min-h-[100dvh] items-center justify-center px-5 py-8">
      <section className="w-full max-w-[420px] rounded-[28px] border border-line bg-white p-6 shadow-lift sm:p-9">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-white"><Coffee size={24} strokeWidth={2.5} /></div>
          <div><p className="text-xs font-bold uppercase tracking-[.18em] text-accent">Crave Junction</p><h1 className="text-2xl font-black tracking-tight">Choose workspace</h1></div>
        </div>
        <p className="mb-5 text-sm leading-6 text-stone-500">Select a role to continue. Password sign-in is turned off for now.</p>
        <div className="space-y-3">
          {workspaces.map(({ role, title, description, icon: Icon }) => {
            const isPending = pending && pendingRole === role;
            return <button key={role} type="button" disabled={pending} onClick={() => chooseRole(role)} className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3 text-left transition hover:border-accent hover:bg-orange-50/40 active:scale-[.99] disabled:opacity-60">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-paper text-accent"><Icon size={21} /></span>
              <span className="min-w-0 flex-1"><span className="block text-base font-bold text-ink">{title}</span><span className="mt-0.5 block text-xs leading-5 text-stone-500">{description}</span></span>
              {isPending && <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-accent/30 border-t-accent" aria-label="Opening workspace" />}
            </button>;
          })}
        </div>
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
      </section>
    </main>
  );
}
