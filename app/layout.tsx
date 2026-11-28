import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Inter, self-hosted by next/font at build time (ADR 0036); exposed as --font-inter for Tailwind's font-sans.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Hawk",
  description: "Watches team promises in chat and reports, with proof, when something really changes.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full font-sans antialiased`}>
      <body className="flex min-h-full flex-col bg-page text-body text-ink">{children}</body>
    </html>
  );
}
