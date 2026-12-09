import { cn } from "@/lib/utils";

export function SectionHead({
  id,
  kicker,
  title,
  lede,
  className,
}: {
  id?: string;
  kicker: string;
  title: string;
  lede?: string;
  className?: string;
}) {
  return (
    <div className={cn("max-w-3xl", className)}>
      <p className="font-mono text-xs uppercase text-pine">{kicker}</p>
      <h2 id={id} className="mt-3 font-display text-3xl font-semibold leading-[1.08] text-balance text-ink sm:text-[2.6rem]">
        {title}
      </h2>
      <span className="floor-rule mt-4" aria-hidden />
      {lede && <p className="mt-4 max-w-2xl text-pretty text-ink-soft sm:text-lg">{lede}</p>}
    </div>
  );
}
