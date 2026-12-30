import { loadPosBootstrap } from "@/app/actions";
import { getSession } from "@/lib/session";
import { PosScreen } from "@/components/pos-screen";

export default async function PosPage() {
  const [result, user] = await Promise.all([loadPosBootstrap(), getSession()]);
  if (!result.ok) return <main className="safe-top flex min-h-[100dvh] items-center justify-center p-6"><p className="rounded-2xl bg-white p-5 text-sm font-bold text-red-700">{result.error}</p></main>;
  return <PosScreen initialData={result.data} staffName={user?.full_name ?? "Staff"} role={user?.role ?? "STAFF"} />;
}
