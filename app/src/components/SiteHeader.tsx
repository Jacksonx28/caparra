"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";

const WalletMultiButton = dynamic(
  () =>
    import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false },
);

const LINKS = [
  { href: "/", label: "Checkout" },
  { href: "/receipts", label: "Receipts" },
  { href: "/pool", label: "Pool" },
];

export default function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-[#e7dec9] bg-[#faf6ee]/95 pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-neutral-900">
          <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-700 text-white">
            <i className="fa-solid fa-shield-halved text-sm" aria-hidden />
          </span>
          <span className="text-base font-semibold">Caparra</span>
          <span className="hidden rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500 sm:inline">
            devnet
          </span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1">
          {LINKS.map((l) => {
            const active =
              l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm",
                  active
                    ? "bg-neutral-900 text-white"
                    : "text-neutral-600 hover:bg-neutral-100",
                )}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden md:block [&_.wallet-adapter-button]:h-9 [&_.wallet-adapter-button]:rounded-full [&_.wallet-adapter-button]:bg-neutral-900 [&_.wallet-adapter-button]:text-sm">
          <WalletMultiButton />
        </div>
      </div>
    </header>
  );
}
