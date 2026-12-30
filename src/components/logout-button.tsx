"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { logoutAction } from "@/app/actions";

export function LogoutButton({ className, label = "Log out" }: { className?: string; label?: string }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  return <button disabled={busy} onClick={() => startTransition(async () => {
    const result = await logoutAction();
    if (result.ok) router.replace("/login");
  })} className={className} aria-label={label}>
    {busy ? "Signing out…" : label}
  </button>;
}
