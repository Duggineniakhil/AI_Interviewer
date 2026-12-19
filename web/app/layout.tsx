import "@fontsource-variable/fraunces";
import "@fontsource-variable/bricolage-grotesque";
import "./globals.css";
import "./product.css";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "Viva - AI Interview Platform", template: "%s · Viva" }, description: "Structured voice interviews and evidence-backed review." };

export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="en" className={GeistSans.variable + " " + GeistMono.variable}><body>{children}</body></html>;
}
