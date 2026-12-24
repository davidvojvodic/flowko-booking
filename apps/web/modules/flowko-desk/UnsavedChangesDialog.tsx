// Flowko U29b (S13): „Neshranjene spremembe“: Urnik's leave/switch confirm. Opens on „Ostani“ (the safe choice;
// ConfirmationContent puts the confirm button first in the DOM, so the focus is set explicitly, the D1 b pattern);
// „Zavrzi in nadaljuj“ discards the draft and runs what the user asked for (the caller's onDiscard).
// Flowko U32c: `body` = the copying screen's text in place of the roster's.
// Flowko U35: no button opens this question, so Radix would leave the focus nowhere: it goes back where it was, unless
// what the user went on to has taken it.
import { useRef } from "react";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { ConfirmationContent, Dialog, DialogContent } from "@calcom/ui/components/dialog";

import { focusUnlessTaken } from "./focusUnlessTaken"; // Flowko U35

export function UnsavedChangesDialog(props: {
  open: boolean;
  onStay: () => void;
  onDiscard: () => void;
  body?: string;
}) {
  const { t } = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const cameFrom = useRef<Element | null>(null); // Flowko U35
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onStay()}>
      <DialogContent
        type="creation"
        ref={ref}
        data-testid="roster-unsaved-dialog"
        onOpenAutoFocus={(event) => {
          cameFrom.current = document.activeElement; // Flowko U35
          const stay = ref.current?.querySelector<HTMLElement>('[data-testid="dialog-rejection"]');
          if (!stay) return;
          event.preventDefault();
          stay.focus();
        }}
        onCloseAutoFocus={(event) => {
          // Flowko U35
          event.preventDefault();
          if (cameFrom.current instanceof HTMLElement) focusUnlessTaken(cameFrom.current);
        }}>
        <ConfirmationContent
          variety="warning"
          title={t("flowko_roster_unsaved_title")}
          confirmBtnText={t("flowko_roster_unsaved_discard")}
          cancelBtnText={t("flowko_roster_unsaved_stay")}
          onConfirm={props.onDiscard}>
          <p className="mt-2">{props.body ?? t("flowko_roster_unsaved_body")}</p>
        </ConfirmationContent>
      </DialogContent>
    </Dialog>
  );
}
