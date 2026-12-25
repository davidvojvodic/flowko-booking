// Flowko U41: what happened meanwhile, above the step it led back to.
"use client";

import { TriangleAlertIcon } from "@coss/ui/icons";

export function Notice({ children }: { children: string }) {
  return (
    <p
      role="alert"
      className="border-subtle bg-subtle text-emphasis mb-4 flex items-start gap-2.5 rounded-[10px] border px-3.5 py-3">
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-[18px] shrink-0" />
      {children}
    </p>
  );
}
