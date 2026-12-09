import HeroFilm from "@/components/HeroFilm";
import HomeStrip from "@/components/HomeStrip";
import QuoteForm from "@/components/QuoteForm";
import RateBoard from "@/components/RateBoard";
import RateWeekChart from "@/components/RateWeekChart";

export default function Home() {
  return (
    <div className="flex flex-col gap-8 pb-16">
      <HeroFilm />
      <RateWeekChart />
      <RateBoard />
      <HomeStrip />
      <QuoteForm />
    </div>
  );
}
