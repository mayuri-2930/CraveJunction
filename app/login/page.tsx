"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Coffee, LockKeyhole } from "lucide-react";
import { loginAction } from "@/app/actions";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      try {
        const result = await loginAction(email, password);
        if (!result.ok) setError(result.error);
        else router.replace(result.data.redirectTo);
      } catch {
        setError("Login is unavailable. Check the connection and try again.");
      }
    });
  }

  return (
    <main className="safe-top flex min-h-[100dvh] items-center justify-center px-5 py-8">
      <section className="w-full max-w-[420px] rounded-[28px] border border-line bg-white p-6 shadow-lift sm:p-9">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-white"><Coffee size={24} strokeWidth={2.5} /></div>
          <div><p className="text-xs font-bold uppercase tracking-[.18em] text-accent">Crave Junction</p><h1 className="text-2xl font-black tracking-tight">Counter login</h1></div>
        </div>
        <p className="mb-6 text-sm leading-6 text-stone-500">Sign in with your staff account to open the counter or kitchen.</p>
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm font-semibold">Email
            <input autoComplete="username" type="email" inputMode="email" required value={email} onChange={(event) => setEmail(event.target.value)} onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })} placeholder="you@cravejunction" className="mt-2 h-14 w-full rounded-2xl border border-line bg-paper px-4 text-base outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/10" />
          </label>
          <label className="block text-sm font-semibold">Password
            <input autoComplete="current-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })} placeholder="Enter password" className="mt-2 h-14 w-full rounded-2xl border border-line bg-paper px-4 text-base outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/10" />
          </label>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
          <button disabled={pending} className="mt-2 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-ink text-base font-bold text-white transition active:bg-stone-700 disabled:opacity-60">
            {pending ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Signing in…</> : <><LockKeyhole size={18} /> Login</>}
          </button>
        </form>
      </section>
    </main>
  );
}
