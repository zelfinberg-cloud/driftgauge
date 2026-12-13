import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "DriftGauge — Know when your model silently changed", template: "%s · DriftGauge" },
  description: "Open-source production LLM reliability observatory: deterministic probes for silent drift, JSON and tool-call breakage, refusal shifts and tail latency, with signed, verifiable result bundles.",
  icons: { icon: "/icon.svg" }
};

export const viewport: Viewport = { themeColor: "#0b1220", width: "device-width", initialScale: 1 };

/** Rendered per request so the proxy's CSP nonce reaches Next.js scripts. */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await headers();
  return (
    <html lang="en">
      <body className="min-h-screen bg-paper font-sans text-ink">{children}</body>
    </html>
  );
}
