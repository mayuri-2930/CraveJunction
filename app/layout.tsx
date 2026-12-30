import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const preferredRegion = "bom1";

export const metadata: Metadata = {
  title: "Crave Junction POS",
  description: "Mobile point of sale and kitchen display for Crave Junction.",
  applicationName: "Crave Junction POS",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Crave POS" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f8f7f2" };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
