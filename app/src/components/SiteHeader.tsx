"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";
import { LogoMark } from "./Logo";
import DisconnectWallet from "./DisconnectWallet";

const WalletMultiButton = dynamic(
  () =>
    import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false },
);

const LINKS = [
  { href: "/", label: "How it works" },
  { href: "/create", label: "Make a link" },
  { href: "/receipts", label: "Receipts" },
  { href: "/pool", label: "Pool" },
];

function isActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  return !href.startsWith("/#") && pathname.startsWith(href);
}

export default function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  // a new page closes the menu
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-cream pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex min-h-11 items-center gap-2.5" aria-label="Caparra, home">
          <LogoMark className="size-9 text-pine" />
          <span className="font-display text-xl font-semibold text-ink">Caparra</span>
          <span className="hidden rounded-full border border-line px-2 py-0.5 font-mono text-xs text-ink-soft sm:inline">
            devnet
          </span>
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {LINKS.map((l) => {
            const active = isActive(l.href, pathname);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex min-h-11 items-center px-3 text-sm font-medium",
                  active ? "text-ink" : "text-ink-soft hover:text-ink",
                )}
              >
                {l.label}
                {active && <span aria-hidden className="absolute inset-x-3 -bottom-[11px] h-[3px] bg-ochre" />}
              </Link>
            );
          })}
        </nav>
        <div className="hidden items-center gap-2 md:flex [&_.wallet-adapter-button]:h-11 [&_.wallet-adapter-button]:rounded-full [&_.wallet-adapter-button]:bg-ink [&_.wallet-adapter-button]:px-5 [&_.wallet-adapter-button]:text-sm">
          <WalletMultiButton />
          <DisconnectWallet />
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="mobile-menu"
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-paper px-4 text-sm font-semibold text-ink md:hidden"
        >
          <i className={open ? "fa-solid fa-xmark" : "fa-solid fa-bars"} aria-hidden />
          Menu
        </button>
      </div>
      {open && (
        <div id="mobile-menu" className="border-t border-line bg-cream md:hidden">
          <nav aria-label="Main" className="mx-auto w-full max-w-6xl px-4 pb-5 pt-2 sm:px-6">
            <ul className="divide-y divide-line-soft">
              {LINKS.map((l) => {
                const active = isActive(l.href, pathname);
                return (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-12 items-center justify-between text-lg font-medium",
                        active ? "text-ink" : "text-ink-soft",
                      )}
                    >
                      {l.label}
                      {active && <span aria-hidden className="h-[3px] w-6 bg-ochre" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex flex-col gap-2 [&_.wallet-adapter-button]:h-12 [&_.wallet-adapter-button]:w-full [&_.wallet-adapter-button]:justify-center [&_.wallet-adapter-button]:rounded-full [&_.wallet-adapter-button]:bg-ink">
              <WalletMultiButton />
              <DisconnectWallet className="w-full justify-center" />
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
