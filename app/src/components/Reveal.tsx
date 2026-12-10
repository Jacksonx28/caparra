"use client";

// Scroll reveal: cards inside a <Reveal> that carry a data-reveal attribute
// slide in and rise with a fade the first time they enter the viewport.
//
// Fail-safe by construction: elements are visible by default, in the server
// HTML and with no script at all. This component only *arms* the hidden
// start state (the .rv-armed class in globals.css) once it is running, an
// IntersectionObserver exists, and the visitor has not asked for reduced
// motion. If anything here throws, the arming is rolled back, so content
// can never be stranded invisible. Transform and opacity only, once per
// element, and the classes come off again when the transition ends so the
// element's own hover transitions are untouched afterwards.

import { useEffect, useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

type RevealProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
};

export default function Reveal({ children, ...rest }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);

  useIsoLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!("IntersectionObserver" in window)) return;

    let io: IntersectionObserver | null = null;
    let mo: MutationObserver | null = null;
    let sweep = 0;

    try {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            const el = e.target as HTMLElement;
            el.classList.add("rv-in");
            io?.unobserve(el);
            el.addEventListener(
              "transitionend",
              (ev) => {
                if (ev.propertyName === "opacity") el.classList.remove("rv-armed", "rv-in");
              },
              { once: true },
            );
          }
        },
        { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
      );

      const arm = () => {
        root.querySelectorAll<HTMLElement>("[data-reveal]:not([data-rv])").forEach((el) => {
          el.dataset.rv = "armed";
          el.classList.add("rv-armed");
          io?.observe(el);
        });
      };
      arm();

      // chain data lands after first paint (receipts, ledger): arm late arrivals too
      mo = new MutationObserver(arm);
      mo.observe(root, { childList: true, subtree: true });

      // belt and braces: anything armed and already on screen after a few
      // seconds is revealed even if the observer somehow missed it
      sweep = window.setTimeout(() => {
        const vh = window.innerHeight;
        root.querySelectorAll<HTMLElement>(".rv-armed:not(.rv-in)").forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.top < vh && r.bottom > 0) {
            el.classList.add("rv-in");
            io?.unobserve(el);
          }
        });
      }, 3000);
    } catch {
      // a failed observer must never leave content hidden
      root.querySelectorAll(".rv-armed").forEach((el) => el.classList.remove("rv-armed", "rv-in"));
      io?.disconnect();
      mo?.disconnect();
    }

    return () => {
      io?.disconnect();
      mo?.disconnect();
      window.clearTimeout(sweep);
    };
  }, []);

  return (
    <div ref={ref} {...rest}>
      {children}
    </div>
  );
}
