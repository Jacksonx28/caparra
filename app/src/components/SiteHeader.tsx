"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";
import { LogoMark } from "./Logo";

const WalletMultiButton = dynamic(
  () =>
    import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false },
);

const LINKS = [
  { href: "/", label: "How it works" },
  { href: "/#make-link", label: "Make a link" },
  { href: "/receipts", label: "Receipts" },
  { href: "/pool", label: "Pool" },
];

export default function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-cream pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Caparra, home">
          <LogoMark className="size-9 text-pine" />
          <span className="font-display text-xl font-semibold text-ink">Caparra</span>
          <span className="hidden rounded-full border border-line px-2 py-0.5 font-mono text-[11px] text-ink-soft sm:inline">
            devnet
          </span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-0.5 sm:gap-1">
          {LINKS.map((l) => {
            const active =
              l.href === "/" ? pathname === "/" : !l.href.startsWith("/#") && pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative px-2 py-2 text-sm font-medium sm:px-3",
                  l.href === "/" || l.href === "/#make-link" ? "hidden md:inline-block" : "",
                  active ? "text-ink" : "text-ink-soft hover:text-ink",
                )}
              >
                {l.label}
                {active && <span aria-hidden className="absolute inset-x-2 -bottom-[13px] h-[3px] bg-ochre sm:inset-x-3" />}
              </Link>
            );
          })}
        </nav>
        <div className="hidden md:block [&_.wallet-adapter-button]:h-10 [&_.wallet-adapter-button]:rounded-full [&_.wallet-adapter-button]:bg-ink [&_.wallet-adapter-button]:px-5 [&_.wallet-adapter-button]:text-sm">
          <WalletMultiButton />
        </div>
      </div>
    </header>
  );
}
