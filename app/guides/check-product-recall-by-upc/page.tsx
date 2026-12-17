import type { Metadata } from "next";
import Link from "next/link";
import UpcChecker from "./UpcChecker";

export const metadata: Metadata = {
  title: "How to Check If a Product Is Recalled by UPC Before You List It",
  description:
    "Recall lookup by UPC for retailers and resellers: check a product against 54,000+ CPSC, FDA and Health Canada recall records before you list, ship or restock it. Free pre-check included.",
  keywords: ["recall lookup UPC", "product recall check API", "is this baby product recalled", "check if product is recalled by UPC"],
  alternates: { canonical: "https://www.nanoempireai.com/guides/check-product-recall-by-upc" },
  openGraph: {
    title: "How to Check If a Product Is Recalled by UPC Before You List It",
    description:
      "Free recall lookup by UPC: screen a product against 54,000+ CPSC, FDA and Health Canada records before you list, ship or restock it.",
    url: "https://www.nanoempireai.com/guides/check-product-recall-by-upc",
    siteName: "Nano Empire AI",
    type: "article",
  },
};

const faqs = [
  {
    q: "How do I check if a product is recalled by UPC?",
    a: "Enter the UPC/GTIN in the free checker on this page, ideally with product name and brand. It screens 54,000+ CPSC, FDA and Health Canada records, rebuilt daily, and returns CLEAR (no match found) or BLOCK (matching record exists).",
  },
  {
    q: "Is a UPC-only recall check reliable?",
    a: "A good first pass, not a complete one. In our GTIN audit, 109 of 120 barcodes published in notices were flagged — but many notices use name and model only. Pair UPC with name and brand; a bare brand is not a product verdict.",
  },
  {
    q: "What does CLEAR mean — is the product guaranteed safe?",
    a: "No. CLEAR means no matching record was found for the identifiers entered. It is safety intelligence, not a legal warranty. If flagged, read the official notice and remedy before listing.",
  },
  {
    q: "How often should I re-check my catalog?",
    a: "At intake for every new SKU, and continuously for listed stock — recalls expand daily. Merchant Shield ($99 CAD/month) re-screens as records land; a signed one-time report is $30.",
  },
  {
    q: "Can I automate recall checks in my store or marketplace?",
    a: "Yes. The RecallGuard match API ($0.10 per call) screens by name, brand and UPC/GTIN machine-to-machine, and the free guard endpoint covers 1–10 item pre-checks. Developer details are at https://www.nanoempireai.com/developers.",
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
};

const h2 = "text-3xl font-bold text-white mt-12 mb-4";
const p = "text-lg leading-relaxed text-[#C9CDD6] mb-5";
const a = "text-[#00B5E2] hover:underline";

export default function CheckProductRecallByUpcPage() {
  return (
    <main className="min-h-screen bg-[#07090D] text-[#F4F1EA] font-sans">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <nav className="border-b border-[#8C92A4]/20 bg-[#07090D]/90 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" className="text-[#8C92A4] hover:text-white transition-colors text-sm font-mono">
            ← Nano Empire AI
          </Link>
          <Link href="/recall-report" className="text-xs font-mono font-bold bg-[#00B5E2] text-black px-3 py-1.5 rounded hover:bg-[#00B5E2]/90">
            Scan Inventory ($30)
          </Link>
        </div>
      </nav>

      <article className="max-w-4xl mx-auto px-6 py-16">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#FF4444]/30 bg-[#FF4444]/10 text-xs text-[#FF4444] font-mono mb-6">
          RETAILER GUIDE · RECALL LOOKUP UPC
        </div>
        <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-white mb-6">
          How to Check If a Product Is Recalled by UPC Before You List It
        </h1>
        <p className={p}>
          If you sell on a marketplace, run a Shopify store, liquidate return pallets, or restock a shelf, a
          recalled product in your catalog is a problem you usually find out about the expensive way: a delisted
          SKU, a platform warning, or a refund wave. Checking before you list takes under a minute — if you check
          the right identifiers, against the right sources. This guide shows how: what a UPC can and cannot tell
          you, why brand alone is not enough, and how to run a free recall lookup by UPC before a product goes
          live.
        </p>

        <UpcChecker />

        <h2 className={h2}>Why UPC alone is not the whole answer</h2>
        <p className={p}>
          A UPC (or GTIN/EAN barcode) feels like it should be a perfect recall key. It is unique, scannable, and
          already in your inventory file. The catch is on the recall-notice side: government recall notices do not
          always publish the barcode. Many notices identify a product by brand, model name, model number and date
          range instead. Some Canadian records are title-only.
        </p>
        <p className={p}>
          That gap is measurable. In our GTIN audit of recall notices that did publish barcodes, 109 of 120 notice
          GTINs were flagged by our index — and 11 were not, which we acknowledge openly rather than hide. The
          lesson for a retailer is not &ldquo;barcodes don&rsquo;t work.&rdquo; It is:{" "}
          <strong className="text-white">
            a barcode check is strongest when you pair the UPC with the product name and brand.
          </strong>{" "}
          UPC-only is a good first pass; UPC + name + brand is a defensible check.
        </p>
        <p className={p}>
          The opposite mistake is checking a bare brand name. A big brand can have decades of recall history across
          unrelated products; treating that history as a product verdict creates false alarms that waste good
          inventory. Always check at the product level: name, brand, and barcode together where you have them.
        </p>

        <h2 className={h2}>The 60-second pre-listing check</h2>
        <ol className="list-decimal pl-6 space-y-4 text-lg leading-relaxed text-[#C9CDD6] mb-5">
          <li>
            <strong className="text-white">Pull your identifiers.</strong> Product name, brand, and UPC/GTIN from
            your listing or inventory sheet. Barcode only? Start there, but add name and brand from packaging if you
            can.
          </li>
          <li>
            <strong className="text-white">Run the free pre-check.</strong> Use the checker embedded in this page.
            It screens your item against 54,000+ normalized recall records from the U.S. Consumer Product Safety
            Commission (CPSC), the U.S. Food and Drug Administration (FDA), and Health Canada, rebuilt daily. One to
            ten items per check, no payment, no signup.
          </li>
          <li>
            <strong className="text-white">Read the verdict correctly.</strong> <code>CLEAR</code> means no matching
            recall record was found for what you entered — it is not a legal guarantee that a product is safe, and
            it is only as good as the identifiers you supplied. <code>BLOCK</code> means a matching record exists
            and the item should not be listed until you have seen the full notice, hazard and remedy.
          </li>
          <li>
            <strong className="text-white">If flagged, unlock the details before you decide.</strong> The free check
            tells you a match exists, how many, and from which sources. The full match — recall ID, hazard
            description, official remedy and a compliance receipt — is available through the paid match call at
            $0.10 per call, or as part of a signed inventory report (below).
          </li>
          <li>
            <strong className="text-white">Document the check.</strong> Save the date, identifiers and verdict with
            the SKU. If a marketplace or insurer asks what you did before listing, &ldquo;we checked on this date,
            here is the record&rdquo; beats a shrug.
          </li>
        </ol>

        <h2 className={h2}>&ldquo;Is this baby product recalled?&rdquo; — why category matters</h2>
        <p className={p}>
          Baby and children&rsquo;s products are where checks pay fastest: high chairs, swings, sleepers, strollers
          and toys are recalled regularly, remedies are strict, and marketplaces enforce them hard. A swing that was
          fine when your supplier bought it can be under an <em>expanded</em> recall by the time it reaches your
          shelf. The same applies to heaters and electronics (fire hazards), furniture (tip-over), and anything with
          a lithium battery. If your catalog touches these categories, a one-time intake check is not enough —
          recalls are announced daily, which is why the index is rebuilt daily.
        </p>

        <h2 className={h2}>From one SKU to the whole catalog</h2>
        <p className={p}>One product by hand is right for a spot check. It does not scale to a 2,000-line inventory file or a weekly supplier feed. Three paid layers cover that:</p>
        <ul className="list-disc pl-6 space-y-4 text-lg leading-relaxed text-[#C9CDD6] mb-5">
          <li>
            <strong className="text-white">Match API — $0.10 per call.</strong> A product recall check API for
            developers and platforms: screens by name, brand and UPC/GTIN machine-to-machine, with full hazard and
            remedy detail. See the <Link className={a} href="/developers">developer gateway</Link>.
          </li>
          <li>
            <strong className="text-white">Signed Recall Match Report — $30 flat.</strong> Upload your inventory
            CSV, get a signed PDF + CSV report screening the whole file. One file in, one auditable report out:{" "}
            <Link className={a} href="/recall-report">recall report page</Link>.
          </li>
          <li>
            <strong className="text-white">Merchant Shield — $99 CAD/month.</strong> Continuous monitoring: your
            catalog is re-screened as new recalls land, so next month&rsquo;s expansion flags the SKU you listed
            today.
          </li>
        </ul>
        <p className={p}>
          Browse the underlying <Link className={a} href="/recalls">federal recalls index</Link> to see the records
          before you trust a verdict.
        </p>

        <h2 className={h2}>What a recall check cannot do</h2>
        <p className={p}>Overclaiming is how safety tools lose trust, so plainly:</p>
        <ul className="list-disc pl-6 space-y-4 text-lg leading-relaxed text-[#C9CDD6] mb-5">
          <li>
            <code>CLEAR</code> means <strong className="text-white">no match found in the records checked, for the
            identifiers entered.</strong> If a notice never published the barcode and your product name differs from
            the notice title, a match can be missed. More identifiers in, better verdict out.
          </li>
          <li>
            Data is only as current as the agencies. The index rebuilds daily, but a recall announced an hour ago
            may not be in any index yet.
          </li>
          <li>
            A result is safety intelligence, not a legal warranty or certificate. When an item is flagged, the
            official agency notice governs.
          </li>
        </ul>
        <p className={p}>
          With those limits understood, a 60-second pre-listing check is still one of the cheapest risk controls a
          retailer can run.
        </p>

        <h2 className={h2}>Frequently asked questions</h2>
        {faqs.map((f) => (
          <div key={f.q} className="mb-8">
            <h3 className="text-xl font-bold text-white mb-2">{f.q}</h3>
            <p className={p}>{f.a}</p>
          </div>
        ))}

        <hr className="border-[#8C92A4]/20 my-10" />
        <p className="text-[#8C92A4]">
          <em>
            RecallGuard by Nano Empire AI screens against 54,000+ normalized CPSC, FDA and Health Canada recall
            records, rebuilt daily. Free pre-check on this page; match API $0.10/call; signed report $30; Merchant
            Shield $99 CAD/month.
          </em>
        </p>
      </article>
    </main>
  );
}
