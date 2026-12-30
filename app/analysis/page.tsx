import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { loadAnalysis } from "@/app/actions";
import { AnalysisDashboard } from "@/components/analysis-dashboard";

export default async function AnalysisPage() {
  const result = await loadAnalysis();
  if (!result.ok) {
    return <main className="safe-top flex min-h-[100dvh] items-center justify-center p-6"><section className="w-full max-w-md rounded-3xl border border-line bg-white p-6 text-center"><BarChart3 className="mx-auto text-accent" size={28} /><h1 className="mt-3 text-xl font-black">Analysis unavailable</h1><p className="mt-2 text-sm text-stone-500">{result.error}</p><Link href="/pos" className="mt-5 flex h-12 items-center justify-center rounded-2xl bg-ink text-sm font-bold text-white">Back to POS</Link></section></main>;
  }
  return <AnalysisDashboard data={result.data} />;
}
