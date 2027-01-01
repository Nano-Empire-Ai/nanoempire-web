import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Ottawa Secondary Suite Checker | Nano Empire AI",
  description:
    "Free 2-minute screening for Ottawa secondary suites and coach houses: ceiling, egress, fire separation, servicing and unit count, with a PASS-screen / FLAG / UNKNOWN receipt. Screening only, not legal or permit advice.",
  alternates: { canonical: "/ottawa-secondary-suite-checker" },
  openGraph: {
    title: "Ottawa Secondary Suite Checker | Nano Empire AI",
    description:
      "Can my Ottawa house legally add a suite — and what blocks it? Free screening receipt; UNKNOWN counts as a flag, never a pass.",
    url: "https://www.nanoempireai.com/ottawa-secondary-suite-checker",
  },
};

export default function CheckerLayout({ children }: { children: ReactNode }) {
  return children;
}
