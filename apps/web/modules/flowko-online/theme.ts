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

export const onlineTheme = { ...ONLINE_TOKENS, colorScheme: "light" } as CSSProperties;

/** The focus ring of everything on the page that takes focus. */
export const FOCUS =
  "focus-visible:outline-brand-default focus-visible:outline-2 focus-visible:outline-offset-2";

/** Every page here: white on a phone, a white card on lilac from a small tablet up. */
export const PAGE = "bg-default text-default sm:bg-muted flex min-h-dvh flex-col text-base";
export const CARD = "sm:bg-default sm:border-subtle sm:rounded-xl sm:border sm:p-7";
export const HEADING = "text-emphasis text-[22px] font-semibold leading-7 tracking-[-0.01em]";
