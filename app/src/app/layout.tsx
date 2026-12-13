import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Bricolage_Grotesque, Hanken_Grotesk, JetBrains_Mono } from "next/font/google";
import Providers from "@/components/Providers";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import "./globals.css";
import "@fortawesome/fontawesome-free/css/all.min.css";

// Display: Bricolage Grotesque, a grotesque with ink traps and some hand in
// it. Body: Hanken Grotesk. Figures: JetBrains Mono, for rates and amounts.
const display = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
  axes: ["opsz"],
});

const body = Hanken_Grotesk({
  variable: "--font-body",
  subsets: ["latin"],
});

const figures = JetBrains_Mono({
  variable: "--font-figures",
  subsets: ["latin"],
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://caparra.vercel.app";
const description =
  "The merchant is paid in full at checkout. If the CoinGecko rate slips past the band, the guarantee pool tops the merchant up automatically. The naira price you quote is the naira price you keep.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Caparra: the naira price you quote is the naira price you keep",
    template: "%s · Caparra",
  },
  description,
  applicationName: "Caparra",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "Caparra",
    url: "/",
    title: "Caparra: the naira price you quote is the naira price you keep",
    description,
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "Caparra. A paper market stall, the real SOL to naira rate as a green ribbon, the ochre floor of the merchant's band, and the green arc that carries the top-up from the guarantee pool back to the stall.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Caparra: the naira price you quote is the naira price you keep",
    description,
    images: ["/og.png"],
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#f7ecd2",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${figures.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-cream font-sans text-ink">
        {/* Google Analytics 4 (property "Caparra", created by Jackson for DeltaV) */}
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-FSNBZ5J1YH"
          strategy="afterInteractive"
        />
        <Script id="ga4-init" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-FSNBZ5J1YH');
          `}
        </Script>
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-full focus:bg-ink focus:px-5 focus:py-3 focus:font-semibold focus:text-paper"
        >
          Skip to content
        </a>
        <Providers>
          <SiteHeader />
          <main id="content" tabIndex={-1} className="flex-1 outline-none">
            {children}
          </main>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
