import HeroFilm from "@/components/HeroFilm";
import HomeStrip from "@/components/HomeStrip";
import PlainWords from "@/components/PlainWords";
import ProvenRun from "@/components/ProvenRun";
import QuoteForm from "@/components/QuoteForm";
import RateBoard from "@/components/RateBoard";
import RateWeekChart from "@/components/RateWeekChart";
import Reveal from "@/components/Reveal";
import WhyFloor from "@/components/WhyFloor";
import { SectionHead } from "@/components/SectionHead";

export default function Home() {
  return (
    <div className="flex flex-col gap-24 pb-24 sm:gap-32">
      <HeroFilm />
      <WhyFloor />
      <RateWeekChart />
      <ProvenRun />
      <HomeStrip />
      <PlainWords />
      <section id="make-link" aria-labelledby="make-link-title" className="mx-auto w-full max-w-6xl scroll-mt-24 px-4 sm:px-6">
        <Reveal>
          <SectionHead
            reveal
            id="make-link-title"
            kicker="Try it on devnet"
            title="Make a payment link."
            lede="Name the price in naira, pick SOL or USDC and choose your band. You get a payment page and a QR code your buyer can scan with any Solana wallet."
          />
          <div className="mt-8 grid gap-4">
            <RateBoard />
            <QuoteForm />
          </div>
        </Reveal>
      </section>
    </div>
  );
}
