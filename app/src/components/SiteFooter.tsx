import Link from "next/link";
import { LogoMark } from "./Logo";

export default function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-line bg-cream-deep pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-8 md:pt-10">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-x-4 gap-y-7 px-4 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] md:gap-8">
        <div className="col-span-2 md:col-span-1">
          <div className="flex items-center gap-2.5">
            <LogoMark className="size-9 text-pine" />
            <span className="font-display text-xl font-semibold">Caparra</span>
          </div>
          <p className="mt-3 max-w-sm text-sm text-pretty text-ink-soft">
            Naira-priced checkout on Solana. The merchant is paid in full at checkout, and if the
            CoinGecko rate slips past their band, the guarantee pool pays the difference.
          </p>
        </div>
        <nav aria-label="Footer" className="text-sm">
          <p className="font-mono text-xs uppercase text-ink-faint">Use it</p>
          <ul className="mt-3 space-y-2">
            <li><Link href="/create" className="text-ink-soft hover:text-ink">Make a payment link</Link></li>
            <li><Link href="/receipts" className="text-ink-soft hover:text-ink">Public receipts</Link></li>
            <li><Link href="/pool" className="text-ink-soft hover:text-ink">The guarantee pool</Link></li>
          </ul>
        </nav>
        <div className="text-sm">
          <p className="font-mono text-xs uppercase text-ink-faint">Built on</p>
          <ul className="mt-3 space-y-2 text-ink-soft">
            <li>Solana devnet, Anchor program</li>
            <li>Rates and market data by CoinGecko</li>
            <li>Solana Pay and Blinks</li>
          </ul>
        </div>
      </div>
      <div className="mx-auto mt-7 flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-ink-soft sm:px-6 sm:text-sm md:mt-10">
        <p>Runs on Solana devnet. Amounts are devnet tokens.</p>
        <p>The merchant is paid in full at checkout. The pool only tops up if the rate slips.</p>
      </div>
    </footer>
  );
}
