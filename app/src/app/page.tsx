import HomeStrip from "@/components/HomeStrip";
import QuoteForm from "@/components/QuoteForm";
import RateBoard from "@/components/RateBoard";
import RateWalk from "@/components/RateWalk";

export default function Home() {
  return (
    <div className="flex flex-col gap-8 pb-16">
      <RateWalk />
      <RateBoard />
      <HomeStrip />
      <QuoteForm />
    </div>
  );
}
