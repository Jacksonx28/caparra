import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Providers from "@/components/Providers";
import SiteHeader from "@/components/SiteHeader";
import "./globals.css";
import "@fortawesome/fontawesome-free/css/all.min.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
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
        alt: "Caparra. A price line swings, a naira price tag stays steady, and the guarantee pool fills the gap when the rate slips.",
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
  themeColor: "#faf6ee",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-[#faf6ee] font-sans text-[#14201c]">
        <Providers>
          <SiteHeader />
          <main className="flex-1">{children}</main>
          <footer className="border-t border-neutral-200 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-neutral-500 sm:px-6">
              <p>Caparra runs on Solana devnet. Rates and market data by CoinGecko.</p>
              <p>The merchant is paid in full at checkout. The pool only tops up later if the rate slips.</p>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
