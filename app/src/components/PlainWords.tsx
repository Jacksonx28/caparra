// The words Caparra uses, in plain language, for anyone new to crypto.
import { SectionHead } from "./SectionHead";

const WORDS: { term: string; plain: string; guarantee?: boolean }[] = [
  { term: "Naira price", plain: "The price on your tag, in ₦. Caparra protects what it is worth, not an amount of tokens." },
  { term: "SOL and USDC", plain: "Two kinds of digital money on the Solana network. SOL's price moves a lot; USDC is a digital dollar and moves much less." },
  { term: "Rate", plain: "How many naira one SOL or one USDC is worth right now. Caparra reads it from CoinGecko, a public price source." },
  { term: "Band", plain: "How far the rate may fall before the pool steps in. A 2% band protects 98% of your price.", guarantee: true },
  { term: "Floor", plain: "The rate at the bottom of your band. If the rate ends below it, the pool pays the difference.", guarantee: true },
  { term: "Premium", plain: "The small fee for the cover, paid into the pool when you create a payment link." },
  { term: "Guarantee pool", plain: "A shared fund, filled by premiums, that pays the top-ups. It is a program on Solana, so it pays on its own.", guarantee: true },
  { term: "Keeper", plain: "An automatic checker. When your cover window closes it reads the rate twice and triggers any top-up." },
  { term: "Public receipt", plain: "A page anyone can open, showing both rates, the maths and every transaction for one sale." },
  { term: "Devnet", plain: "Solana's test network. Everything on this demo uses test money with no real value." },
];

export default function PlainWords() {
  return (
    <section aria-labelledby="plain-words" className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      <SectionHead
        id="plain-words"
        kicker="In plain words"
        title="New to crypto? Here is every word we use."
        lede="You do not need to know how Solana works to sell with Caparra. These ten words cover everything on this site."
      />
      <dl className="mt-8 grid gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
        {WORDS.map((w) => (
          <div key={w.term} className="bg-paper p-5 sm:p-6">
            <dt className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
              {w.guarantee && <span aria-hidden className="h-[5px] w-4 shrink-0 bg-ochre" />}
              {w.term}
            </dt>
            <dd className="mt-1.5 text-pretty text-ink-soft">{w.plain}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
