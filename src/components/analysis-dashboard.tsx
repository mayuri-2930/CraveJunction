import Link from "next/link";
import { ArrowLeft, BarChart3, CreditCard, Lightbulb, Receipt, TrendingUp, Utensils } from "lucide-react";
import type { AnalysisSnapshot } from "@/app/actions";
import { rupees } from "@/lib/types";

function dateLabel(day: string) {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
}

export function AnalysisDashboard({ data }: { data: AnalysisSnapshot }) {
  const maxEarnings = Math.max(...data.weekly.map((day) => day.earnings), 1);
  const maxDishCount = Math.max(...data.topDishes.map((dish) => dish.quantity), 1);
  const maxCategoryCount = Math.max(...data.topCategories.map((category) => category.quantity), 1);
  const maxPayment = Math.max(...data.paymentMix.map((payment) => payment.earnings), 1);

  return <main className="safe-top min-h-[100dvh] bg-paper pb-8">
    <header className="sticky top-0 z-10 flex h-[60px] items-center gap-3 border-b border-line bg-paper/95 px-3 backdrop-blur">
      <Link href="/pos" aria-label="Back to POS" className="flex h-11 w-11 items-center justify-center rounded-2xl active:bg-stone-200"><ArrowLeft size={20} /></Link>
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-white"><BarChart3 size={20} /></div>
      <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[.16em] text-accent">Admin</p><h1 className="text-lg font-black leading-tight">Analysis</h1></div>
      <Link href="/pos" className="flex h-11 items-center rounded-xl px-3 text-sm font-bold active:bg-stone-200">POS</Link>
    </header>

    <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 sm:pt-8">
      <div className="mb-5"><p className="text-xs font-bold uppercase tracking-[.18em] text-accent">Sales and dish patterns</p><h2 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">How the cafe is doing</h2><p className="mt-2 text-sm text-stone-500">Today’s sales and the dishes customers have been choosing over the last 30 days.</p></div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Today's summary">
        <MetricCard label="Earnings today" value={rupees(data.today.earnings)} icon={<TrendingUp size={19} />} detail="Billed sales" tone="orange" />
        <MetricCard label="Bills today" value={String(data.today.bills)} icon={<Receipt size={19} />} detail="Completed orders" tone="green" />
        <MetricCard label="Dishes sold" value={String(data.today.dishesSold)} icon={<Utensils size={19} />} detail="Active billed items" tone="lavender" />
        <MetricCard label="Average bill" value={rupees(data.today.averageBill)} icon={<CreditCard size={19} />} detail="Sales per bill" tone="yellow" />
      </section>

      <section className="mt-4 rounded-[24px] border border-line bg-white p-4 sm:p-5" aria-labelledby="weekly-heading">
        <div className="flex items-start justify-between gap-3"><div><h3 id="weekly-heading" className="text-base font-extrabold">Earnings · last 7 days</h3><p className="mt-1 text-xs text-stone-500">Completed bills by local cafe day</p></div><span className="rounded-xl bg-paper px-3 py-2 text-xs font-bold">{rupees(data.weekly.reduce((sum, day) => sum + day.earnings, 0))}</span></div>
        <div className="mt-5 flex h-40 items-end justify-between gap-2" role="img" aria-label="Daily earnings over the last seven days">
          {data.weekly.map((day) => {
            const height = day.earnings > 0 ? Math.max(7, (day.earnings / maxEarnings) * 100) : 3;
            return <div key={day.day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2" title={`${dateLabel(day.day)}: ${rupees(day.earnings)}, ${day.bills} bills`}>
              <span className="max-w-full truncate text-[10px] font-semibold text-stone-500">{day.earnings ? rupees(day.earnings) : "₹0"}</span>
              <div className="flex h-24 w-full items-end justify-center"><div className="w-full max-w-9 rounded-t-xl bg-accent" style={{ height: `${height}%` }} /></div>
              <span className="text-xs font-bold text-stone-500">{dateLabel(day.day)}</span>
            </div>;
          })}
        </div>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="rounded-[24px] border border-line bg-white p-4 sm:p-5" aria-labelledby="dish-heading">
          <div className="flex items-start justify-between"><div><h3 id="dish-heading" className="text-base font-extrabold">Most ordered dishes</h3><p className="mt-1 text-xs text-stone-500">Quantity sold over the last 30 days</p></div><Utensils className="text-moss" size={20} /></div>
          {data.topDishes.length ? <div className="mt-4 space-y-4">{data.topDishes.map((dish, index) => <div key={`${dish.category}-${dish.name}`}>
            <div className="mb-1.5 flex items-center gap-2"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-paper text-xs font-black text-stone-500">{index + 1}</span><span className="min-w-0 flex-1 truncate text-sm font-bold">{dish.name}</span><span className="shrink-0 text-xs font-bold text-stone-500">{dish.quantity} sold</span></div>
            <div className="ml-8 h-2 overflow-hidden rounded-full bg-paper"><div className="h-full rounded-full bg-moss" style={{ width: `${Math.max(5, (dish.quantity / maxDishCount) * 100)}%` }} /></div>
            <p className="ml-8 mt-1 text-[11px] text-stone-400">{dish.category} · {rupees(dish.earnings)}</p>
          </div>)}</div> : <EmptyState text="No completed dish sales in this period yet." />}
        </section>

        <section className="rounded-[24px] border border-line bg-white p-4 sm:p-5" aria-labelledby="category-heading">
          <div className="flex items-start justify-between"><div><h3 id="category-heading" className="text-base font-extrabold">Popular categories</h3><p className="mt-1 text-xs text-stone-500">Dishes sold over the last 30 days</p></div><BarChart3 className="text-accent" size={20} /></div>
          {data.topCategories.length ? <div className="mt-4 space-y-4">{data.topCategories.map((category) => <div key={category.category}>
            <div className="mb-1.5 flex justify-between gap-3"><span className="truncate text-sm font-bold">{category.category}</span><span className="shrink-0 text-xs font-bold text-stone-500">{category.quantity}</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-paper"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(5, (category.quantity / maxCategoryCount) * 100)}%` }} /></div>
          </div>)}</div> : <EmptyState text="Category trends will appear after bills are recorded." />}
        </section>

        <section className="rounded-[24px] border border-line bg-white p-4 sm:p-5" aria-labelledby="combo-heading">
          <div className="flex items-start justify-between"><div><h3 id="combo-heading" className="text-base font-extrabold">Combo ideas</h3><p className="mt-1 text-xs text-stone-500">Dishes appearing together in bills over 30 days</p></div><Lightbulb className="text-amber-500" size={20} /></div>
          {data.combos.length ? <div className="mt-4 space-y-2">{data.combos.map((combo) => <div key={`${combo.first}-${combo.second}`} className="flex min-h-14 items-center gap-3 rounded-2xl bg-paper px-3 py-2"><div className="flex min-w-0 flex-1 items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm font-bold">{combo.first}</span><span className="shrink-0 text-xs font-black text-accent">+</span><span className="min-w-0 flex-1 truncate text-sm font-bold">{combo.second}</span></div><span className="shrink-0 rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-stone-500">{combo.orders} bills</span></div>)}</div> : <EmptyState text="Combo suggestions appear when dishes have been ordered together." />}
          <p className="mt-3 text-[11px] leading-5 text-stone-400">These are order patterns to help you plan a combo; they do not change menu prices.</p>
        </section>

        <section className="rounded-[24px] border border-line bg-white p-4 sm:p-5" aria-labelledby="payment-heading">
          <div className="flex items-start justify-between"><div><h3 id="payment-heading" className="text-base font-extrabold">Payment mix today</h3><p className="mt-1 text-xs text-stone-500">Billed sales by payment method</p></div><CreditCard className="text-moss" size={20} /></div>
          {data.paymentMix.length ? <div className="mt-4 space-y-4">{data.paymentMix.map((payment) => <div key={payment.method}>
            <div className="mb-1.5 flex justify-between gap-3"><span className="text-sm font-bold">{payment.method}<span className="ml-2 text-xs font-medium text-stone-400">{payment.bills} bills</span></span><span className="text-sm font-extrabold">{rupees(payment.earnings)}</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-paper"><div className="h-full rounded-full bg-[#426b52]" style={{ width: `${Math.max(5, (payment.earnings / maxPayment) * 100)}%` }} /></div>
          </div>)}</div> : <EmptyState text="Payment breakdown will appear after the first bill." />}
          <div className="mt-5 rounded-2xl border border-dashed border-line px-3 py-3 text-xs leading-5 text-stone-500">Expense tracking is not available in this database yet. This dashboard reports billed sales and customer orders.</div>
        </section>
      </div>
    </div>
  </main>;
}

function MetricCard({ label, value, detail, icon, tone }: { label: string; value: string; detail: string; icon: React.ReactNode; tone: "orange" | "green" | "lavender" | "yellow" }) {
  const colors = { orange: "bg-[#fff2df] text-accent", green: "bg-[#edf4ee] text-moss", lavender: "bg-[#f0edff] text-[#65569b]", yellow: "bg-[#fff6d9] text-[#8b6a12]" };
  return <article className="min-h-[132px] rounded-[22px] border border-line bg-white p-4"><div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-stone-500">{label}</span><span className={`flex h-9 w-9 items-center justify-center rounded-xl ${colors[tone]}`}>{icon}</span></div><p className="mt-3 truncate text-2xl font-black tracking-tight">{value}</p><p className="mt-1 text-[11px] text-stone-400">{detail}</p></article>;
}

function EmptyState({ text }: { text: string }) {
  return <p className="mt-5 rounded-2xl bg-paper px-4 py-5 text-center text-sm text-stone-500">{text}</p>;
}
