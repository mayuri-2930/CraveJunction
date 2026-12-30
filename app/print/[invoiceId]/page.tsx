import { loadInvoice } from "@/app/actions";
import { ReceiptScreen } from "@/components/receipt-screen";
import { notFound } from "next/navigation";

export default async function PrintPage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;
  const result = await loadInvoice(invoiceId);
  if (!result.ok) notFound();
  return <ReceiptScreen invoice={result.data} />;
}
