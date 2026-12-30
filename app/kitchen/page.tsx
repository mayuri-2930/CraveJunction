import { loadKitchenOrders } from "@/app/actions";
import { getSession } from "@/lib/session";
import { KitchenScreen } from "@/components/kitchen-screen";

export default async function KitchenPage() {
  const [result, user] = await Promise.all([loadKitchenOrders(), getSession()]);
  if (!result.ok) return <main className="safe-top flex min-h-[100dvh] items-center justify-center p-6"><p className="rounded-2xl bg-white p-5 text-sm font-bold text-red-700">{result.error}</p></main>;
  return <KitchenScreen initialOrders={result.data} staffName={user?.full_name ?? "Kitchen"} />;
}
