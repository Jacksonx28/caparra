import Link from "next/link";
import HeroFilm from "@/components/HeroFilm";
import HomeStrip from "@/components/HomeStrip";
import PlainWords from "@/components/PlainWords";
import ProvenRun from "@/components/ProvenRun";
import RateWeekChart from "@/components/RateWeekChart";
import Reveal from "@/components/Reveal";
import WhyFloor from "@/components/WhyFloor";

export default function Home() {
  return (
    <div className="flex flex-col gap-24 pb-24 sm:gap-32">
      <HeroFilm />
      <WhyFloor />
      <RateWeekChart />
      <ProvenRun />
      <HomeStrip />
      <PlainWords />
      <section aria-labelledby="cta-title" className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <Reveal>
          <div className="flex flex-col items-start gap-5 rounded-3xl bg-pine px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-10 sm:py-10">
            <div>
              <h2 id="cta-title" className="font-display text-2xl font-semibold text-balance text-paper sm:text-3xl">
                The price you quote is the price you keep.
              </h2>
              <p className="mt-2 max-w-xl text-pretty text-paper/80">
                Name the price in naira, pick SOL or USDC and choose your band. Your buyer gets a
                payment page and a QR code for any Solana wallet.
              </p>
            </div>
            <Link
              href="/create"
              className="inline-flex min-h-12 shrink-0 items-center rounded-full bg-paper px-6 text-sm font-semibold text-pine hover:bg-cream"
            >
              Make a payment link
            </Link>
          </div>
        </Reveal>
      </section>
    </div>
  );
}
