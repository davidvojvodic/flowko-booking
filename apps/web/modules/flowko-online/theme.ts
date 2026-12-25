// Flowko U41: Flowko's colours for the booking page. The route group of the public pages does not load
// styles/flowko-theme.css, and its other pages must not change, so the page sets the same tokens (theme.test.ts) on its
// own root element. Always the light look, whatever the visitor's device asks for.
import type { CSSProperties } from "react";

export const ONLINE_TOKENS: Record<`--cal-${string}`, string> = {
  "--cal-bg": "#ffffff",
  "--cal-bg-muted": "#fcf8ff",
  "--cal-bg-subtle": "#f5f0ff",
  "--cal-bg-emphasis": "#e8e0f5",
  "--cal-border": "#d9cfea",
  "--cal-border-subtle": "#e8e0f5",
  "--cal-border-emphasis": "#b9aedf",
  "--cal-text-emphasis": "#1a1a2e",
  "--cal-text": "#33334d",
  "--cal-text-subtle": "#6b6b8a",
  "--cal-text-muted": "#83839e",
  "--cal-brand": "#7a3fd1",
  "--cal-brand-emphasis": "#6a31bf",
  "--cal-brand-subtle": "#decff4",
  "--cal-brand-text": "#ffffff",
};

/**
 * The app's own red and green, which it turns pale for a device in dark mode: unreadable on this white. The border of a
 * field with a mistake takes the red of its text; the app's is too pale to see.
 */
const FIXED_TOKENS = {
  "--cal-text-error": "#811d1d",
  "--cal-border-error": "#811d1d",
  "--cal-text-success": "#285239",
};

export const onlineTheme = { ...ONLINE_TOKENS, ...FIXED_TOKENS, colorScheme: "light" } as CSSProperties;

/** The focus ring of everything on the page that takes focus. */
export const FOCUS =
  "focus-visible:outline-brand-default focus-visible:outline-2 focus-visible:outline-offset-2";

/**
 * `bg-muted` is another library's grey, the lilac token is `bg-cal-muted`.
 * Every page here: white on a phone, a white card on lilac from a small tablet up.
 */
export const PAGE = "bg-default text-default sm:bg-cal-muted flex min-h-dvh flex-col text-base";
export const CARD = "sm:bg-default sm:border-subtle sm:rounded-xl sm:border sm:p-7";
/** Each step's heading takes the focus when the step is reached, without a ring: nothing can be done there. */
export const HEADING = "text-emphasis text-[22px] font-semibold leading-7 tracking-[-0.01em] outline-none";

const BUTTON = `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border transition-colors duration-150 motion-reduce:transition-none ${FOCUS}`;
export const MAIN_BUTTON = `${BUTTON} bg-brand-default text-brand border-brand-default hover:bg-brand-emphasis min-h-12 px-5 text-base font-semibold`;
export const PLAIN_BUTTON = `${BUTTON} bg-default text-emphasis border-default hover:bg-subtle min-h-11 px-4 font-medium`;
/** A row of a list that is one large button. */
export const LIST = "border-subtle divide-subtle divide-y overflow-hidden rounded-xl border";
