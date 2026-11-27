import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hawk",
  description: "Watches team promises in chat and reports, with proof, when something really changes.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
