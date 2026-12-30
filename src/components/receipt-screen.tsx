"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Download, Share2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { jsPDF } from "jspdf";
import type { InvoiceView } from "@/app/actions";
import { rupees } from "@/lib/types";

export function ReceiptScreen({ invoice }: { invoice: InvoiceView }) {
  const router = useRouter();
  const [sharing, setSharing] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => window.print(), 350);
    return () => window.clearTimeout(timer);
  }, []);

  async function shareReceipt() {
    setSharing(true);
    setMessage("");
    try {
      const height = Math.max(145, 112 + invoice.lines.length * 8);
      const pdf = new jsPDF({ unit: "mm", format: [80, height] });
      let y = 10;
      pdf.setFont("courier", "bold"); pdf.setFontSize(15); pdf.text("CRAVE JUNCTION", 40, y, { align: "center" }); y += 7;
      pdf.setFont("courier", "normal"); pdf.setFontSize(8); pdf.text("[Cafe address]", 40, y, { align: "center" }); y += 4;
      pdf.text("FSSAI: [Add license number]", 40, y, { align: "center" }); y += 6;
      pdf.setLineWidth(0.2); pdf.line(5, y, 75, y); y += 5;
      pdf.text(`Invoice: ${invoice.invoice_number}`, 5, y); y += 4;
      pdf.text(new Date(invoice.billed_at).toLocaleString("en-IN"), 5, y); y += 4;
      pdf.text(`Payment: ${invoice.payment_method}`, 5, y); y += 4;
      pdf.text(`Table: ${invoice.table_number ? invoice.table_number : "TAKEAWAY"}`, 5, y); y += 5;
      pdf.line(5, y, 75, y); y += 5;
      for (const line of invoice.lines) {
        const nameLines = pdf.splitTextToSize(`${line.name}  x${line.quantity}`, 55) as string[];
        pdf.text(nameLines, 5, y); pdf.text(rupees(line.amount), 75, y, { align: "right" });
        y += Math.max(5, nameLines.length * 4) + 2;
      }
      pdf.line(5, y, 75, y); y += 7;
      pdf.setFont("courier", "bold"); pdf.setFontSize(12);
      pdf.text("TOTAL", 5, y); pdf.text(rupees(invoice.grand_total), 75, y, { align: "right" }); y += 9;
      pdf.setFont("courier", "normal"); pdf.setFontSize(9); pdf.text("Thank you. See you again!", 40, y, { align: "center" });
      const blob = pdf.output("blob");
      const file = new File([blob], `${invoice.invoice_number}.pdf`, { type: "application/pdf" });
      const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean; share?: (data: ShareData) => Promise<void> };
      if (nav.share && nav.canShare?.({ files: [file] })) await nav.share({ title: `Receipt ${invoice.invoice_number}`, files: [file] });
      else {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.name; anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMessage("PDF saved. You can attach it to a message.");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") setMessage("Share canceled.");
      else setMessage("Could not share PDF. Use your browser’s print or save option.");
    } finally { setSharing(false); }
  }

  const billedAt = new Date(invoice.billed_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  return <main className="min-h-[100dvh] bg-paper px-4 py-4 sm:py-8">
    <div className="no-print mx-auto mb-4 flex max-w-[520px] items-center justify-between gap-3"><button onClick={() => router.push("/pos")} className="flex h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold active:bg-stone-200"><ArrowLeft size={18} /> Back to POS</button><button disabled={sharing} onClick={shareReceipt} className="flex h-12 items-center gap-2 rounded-2xl bg-accent px-4 text-sm font-extrabold text-white disabled:opacity-60"><Share2 size={17} />{sharing ? "Preparing…" : "Share receipt"}</button></div>
    {message && <p role="status" className="no-print mx-auto mb-3 max-w-[520px] rounded-xl bg-white p-3 text-sm font-semibold text-stone-600">{message}</p>}
    <article className="receipt mx-auto w-full max-w-[360px] bg-white px-5 py-6 text-[13px] shadow-sm print:w-[80mm] print:max-w-none print:px-[5mm] print:py-[5mm] print:shadow-none">
      <header className="text-center"><p className="text-xl font-black tracking-wide">CRAVE JUNCTION</p><p className="mt-1 text-xs">[Cafe address]</p><p className="mt-1 text-xs">FSSAI: [Add license number]</p></header>
      <hr className="my-4 border-dashed border-stone-400" />
      <div className="space-y-1 text-xs"><p><strong>Invoice:</strong> {invoice.invoice_number}</p><p><strong>Date:</strong> {billedAt}</p><p><strong>Payment:</strong> {invoice.payment_method}</p><p><strong>Table:</strong> {invoice.table_number ? `Table ${invoice.table_number}` : "TAKEAWAY"}</p></div>
      <hr className="my-4 border-dashed border-stone-400" />
      <div className="space-y-3">{invoice.lines.map((line, index) => <div key={`${line.name}-${index}`} className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-semibold">{line.name}</p><p className="text-xs text-stone-500">Qty {line.quantity}</p></div><p className="shrink-0 font-semibold">{rupees(line.amount)}</p></div>)}</div>
      <hr className="my-4 border-dashed border-stone-400" />
      <div className="flex items-center justify-between text-base font-black"><span>TOTAL</span><span>{rupees(invoice.grand_total)}</span></div>
      <p className="mt-6 text-center text-xs font-medium">Thank you. See you again!</p>
    </article>
    <button onClick={() => window.print()} className="no-print mx-auto mt-4 flex h-12 max-w-[360px] w-full items-center justify-center gap-2 rounded-2xl border border-line bg-white text-sm font-bold"><Download size={17} /> Print or save PDF</button>
  </main>;
}
