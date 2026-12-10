// The hero's two clocks, in one place for the page and the scene.
//
// The film (scene.ts) has its own progress, 0 to 1, tuned to its
// choreography: FILM_AT is where each of the six steps begins on it.
//
// The scroll gives the opening and each step the same share, so no step is
// squeezed: step k's words appear at SCROLL_AT[k] = (k + 1) / 7. Inside each
// share the film eases, slowing as a step ends and the next begins, so every
// step lands before the next one starts.
//
// No three.js here: the page imports this without loading the scene.

/** where each step starts on the film's own progress */
export const FILM_AT = [0.07, 0.22, 0.38, 0.56, 0.68, 0.85] as const;

/** the words change a moment before the film's step starts */
const LEAD = 0.012;

/** where each step's words appear on the scroll: the opening and six steps share it equally */
export const SCROLL_AT = FILM_AT.map((_, k) => (k + 1) / (FILM_AT.length + 1));

const S = [0, ...SCROLL_AT, 1];
const F = [0, ...FILM_AT.map((f) => f - LEAD), 1];
/** how much each step slows at its ends: 0 is even speed, 1 comes to rest */
const EASE = 0.6;

const smooth = (u: number) => u * u * (3 - 2 * u);

/** film progress for a scroll progress */
export function filmAt(scroll: number): number {
  const v = Math.min(1, Math.max(0, scroll));
  let i = 0;
  while (i < S.length - 2 && v >= S[i + 1]) i++;
  const u = (v - S[i]) / (S[i + 1] - S[i]);
  return F[i] + (F[i + 1] - F[i]) * (u + (smooth(u) - u) * EASE);
}

/** the step whose words show at a scroll progress; -1 while the opening shows */
export function stepAt(scroll: number): number {
  let i = -1;
  for (let k = 0; k < SCROLL_AT.length; k++) if (scroll >= SCROLL_AT[k]) i = k;
  return i;
}

/** where a jump to step k lands: most of the way into its share, its motion done */
export function landAt(k: number): number {
  return SCROLL_AT[k] + 0.7 / (FILM_AT.length + 1);
}

/** the progress bar under the steps: empty as step 1 starts, full as the story ends */
export function barAt(scroll: number): number {
  return Math.min(1, Math.max(0, (scroll - SCROLL_AT[0]) / (0.98 - SCROLL_AT[0])));
}
