import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-20 text-center sm:px-6">
      <p className="font-mono text-xs uppercase text-pine">Caparra on devnet</p>
      <h1 className="mt-3 font-display text-4xl font-semibold text-balance text-ink sm:text-5xl">
        That page is not on the record.
      </h1>
      <span className="floor-rule mx-auto mt-4" aria-hidden />
      <p className="mx-auto mt-4 max-w-md text-pretty text-ink-soft">
        The link may be mistyped, or the quote it points to does not exist. Every real quote has a
        public receipt.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          href="/receipts"
          className="inline-flex min-h-12 items-center rounded-full bg-pine px-6 text-sm font-semibold text-paper hover:bg-pine-deep"
        >
          See the receipts
        </Link>
        <Link
          href="/create"
          className="inline-flex min-h-12 items-center rounded-full border border-ink/25 px-6 text-sm font-semibold text-ink hover:border-ink/45"
        >
          Make a payment link
        </Link>
      </div>
    </div>
  );
}
