import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://www.nanoempireai.com"),
  alternates: {
    canonical: "/",
  },
  title: "Nano Empire AI | Product Recall Screening & Federal RFP Compliance",
  description:
    "Deterministic US & Canadian product recall screening (54,000+ CPSC, FDA & Health Canada records) and 19-column federal RFP compliance matrices ($299).",
  keywords: [
    "Product Recall Screening",
    "CPSC eFiling Compliance",
    "Health Canada Recalls",
    "Federal RFP Compliance Matrix",
    "CanadaBuys BidShield",
    "MCP Server",
    "Nano Empire AI",
  ],
  openGraph: {
    title: "Nano Empire AI — Deterministic Compliance Reports ($30–$299)",
    description:
      "Flat-price recall reports ($30) and federal RFP compliance matrices ($299) in under 24 hours. Built for humans and AI agents (MCP / x402).",
    url: "https://www.nanoempireai.com",
    siteName: "Nano Empire AI",
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
      },
    ],
    locale: "en_US",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        {/* Machine-First Discovery Links */}
        <link rel="agent-card" href="/.well-known/agent-card.json" type="application/json" />
        <link rel="ard" href="https://www.nanoempireai.com/.well-known/ard.json" type="application/ard+json" />
        <link rel="ai-catalog" href="https://www.nanoempireai.com/.well-known/ai-catalog.json" />
        <link rel="mcp-server" href="/.well-known/mcp.json" type="application/json" />
        <link rel="llms-context" href="/llms.txt" type="text/plain" />
        <link rel="openapi" href="/openapi.json" type="application/json" />
        <meta name="nano-empire-gateway" content="v1.0.0" />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased bg-[#07090D] text-[#F4F1EA]`}>
        {children}
        <footer style={{ textAlign: "center", padding: "1rem 0 1.5rem", display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: "0.75rem" }}>
          <a href="https://serverdex.io/server/com-nanoempireai-recallguard?utm_source=report-badge" target="_blank" rel="noopener noreferrer"><img src="/badges/serverdex-badge.svg" alt="RecallGuard — North American Product Recall & VIN Verification MCP — Serverdex Report Card A" height="22" /></a>
          <a href="https://www.agenthunter.io/agent/recallguard-north-american-product-recall-vin-verification-mcp" target="_blank" rel="noopener noreferrer" style={{ fontSize: "12px", color: "#94a3b8", border: "1px solid #334155", borderRadius: "4px", padding: "2px 8px", textDecoration: "none" }}>Featured on AgentHunter</a>
          <a href="https://shipx.live/products/recallguard?ref=badge" target="_blank" rel="noopener noreferrer"><img src="/badges/shipx-badge.svg" alt="Featured on ShipX" width="176" height="54" loading="lazy" /></a>
          <a href="https://glama.ai/mcp/connectors/com.nanoempireai/recallguard" target="_blank" rel="noopener noreferrer" style={{ fontSize: "12px", color: "#94a3b8", border: "1px solid #334155", borderRadius: "4px", padding: "2px 8px", textDecoration: "none" }}>RecallGuard on Glama</a>
        </footer>
      </body>
    </html>
  );
}
