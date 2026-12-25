// Flowko U41: a new screen starts at its top, with the focus on its heading, which a screen reader then reads. The one the
// page was opened with takes no focus.
"use client";

import { type RefObject, useEffect, useRef } from "react";

export function useScreen(
  /** The name of what is shown. */
  screen: string,
  /** The screen's own answer is there; until then another heading may stand in its place. */
  ready: boolean
): {
  /** Around the screen; its first h2 is the heading. */
  content: RefObject<HTMLDivElement | null>;
  toHeading: () => void;
} {
  const content = useRef<HTMLDivElement>(null);
  const shown = useRef(screen);
  const toHeading = () => content.current?.querySelector("h2")?.focus({ preventScroll: true });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the screen changes
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    window.scrollTo(0, 0);
    toHeading();
  }, [screen]);
  // The heading that stood there while the answer was on its way is another one than the screen's own.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the answer has arrived
  useEffect(() => {
    if (ready && document.activeElement === document.body) toHeading();
  }, [ready]);
  return { content, toHeading };
}
