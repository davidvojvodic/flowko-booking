/** Flowko U35: puts the focus here when it is nowhere, so it never leaves what the user went on to. */
export function focusUnlessTaken(element: HTMLElement | null | undefined): void {
  if (document.activeElement === document.body) element?.focus();
}
