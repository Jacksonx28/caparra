// The Caparra mark, drawn from the founder's logo: the rate line falling,
// the arc that catches it, and the ochre floor they both stand on.
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="16 20 60 58" className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path
        fill="currentColor"
        d="M70.6 32.9 C62.5 26.6 52.4 25.2 44.9 28.6 C33.3 33.6 26.3 45.8 27.3 57.4 C28 64.2 31.8 68.9 36.3 71.6 L40 71.6 C34.8 68.6 30.8 63.4 29.9 56.8 C28.9 45.6 35.2 35 45.8 30.4 C53 27.4 62 28.4 70.4 33.4 Z"
      />
      <path
        fill="currentColor"
        d="M18.1 22.4 C25 23.6 33 27 39 31.2 C48 37.4 55.6 44.6 60.6 52.4 C65.6 60 69.6 68 72 74.4 C69.4 68.4 64.6 60.4 59.6 53.2 C54.6 45.6 47 38.6 38.4 32.4 C32 28 25 24.4 18.1 22.4 Z"
      />
      <rect x="22.8" y="71.6" width="54.4" height="3.9" fill="var(--color-ochre)" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={className}>
      <span className="font-display text-xl font-semibold text-ink">Caparra</span>
    </span>
  );
}
