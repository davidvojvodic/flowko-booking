// Flowko U32d: „Popravi podatke“ in the booking details sheet: the customer's name, phone and e-mail with today's
// values, a form like the move panel. Saving changes this appointment only and mails nobody. Only the fields that were
// changed are sent, and a field left alone follows the calendar, so another desk's correction meanwhile is not
// overwritten with an old value. Clearing both contacts is refused unless the customer has a name only already (the
// server checks it again). An error puts the focus into its field.
import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Button } from "@calcom/ui/components/button";
import { TextField } from "@calcom/ui/components/form";
import { useEffect, useId, useRef, useState } from "react";
import { useDeskContext } from "./DeskContext";
import { useDeskWrites } from "./useDeskWrites";

type Fields = { name: string; phone: string; email: string };

export function CorrectCustomerPanel(props: { booking: DeskBooking; onClose: () => void }) {
  const { t } = useLocale();
  const writes = useDeskWrites(useDeskContext());
  const { booking, onClose } = props;
  const { customer } = booking;
  /** What was typed, and the value the field showed before that. */
  const [edits, setEdits] = useState<Partial<Record<keyof Fields, { text: string; from: string }>>>({});
  const [error, setError] = useState<{ field: keyof Fields; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const stored: Fields = { name: customer.name, phone: customer.phone ?? "", email: customer.email ?? "" };
  const valueOf = (key: keyof Fields) => edits[key]?.text ?? stored[key];
  const isChanged = (key: keyof Fields) => {
    const edit = edits[key];
    return edit !== undefined && edit.text.trim() !== edit.from;
  };
  const emailReplaced =
    customer.email !== null &&
    isChanged("email") &&
    valueOf("email").trim().toLowerCase() !== customer.email.toLowerCase();

  // As the move panel: into view, and the focus on the heading, so Tab goes straight to the first field.
  const panelRef = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    panelRef.current?.scrollIntoView?.({ block: "nearest" });
    titleRef.current?.focus();
  }, []);

  // The fields are off while it saves, so the focus can go back only after that.
  const id = useId();
  const inputs = {
    name: useRef<HTMLInputElement>(null),
    phone: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
  };
  const focusNext = useRef<Element | null>(null);
  useEffect(() => {
    if (busy || !focusNext.current) return;
    if (focusNext.current instanceof HTMLElement) focusNext.current.focus();
    focusNext.current = null;
  }, [busy, error]);
  const fail = (field: keyof Fields, message: string) => {
    focusNext.current = inputs[field].current;
    setError({ field, message });
  };

  const save = async () => {
    const name = valueOf("name").trim();
    const phone = valueOf("phone").trim() || null;
    const email = valueOf("email").trim() || null;
    if (name === "") return fail("name", "flowko_desk_required_name");
    if (!phone && !email && (customer.phone || customer.email)) {
      return fail("phone", "flowko_desk_required_contact");
    }
    const changes = {
      ...(isChanged("name") && { name }),
      ...(isChanged("phone") && { phone }),
      ...(isChanged("email") && { email }),
    };
    if (Object.keys(changes).length === 0) return onClose();
    const focused = document.activeElement;
    setError(null);
    setBusy(true);
    const outcome = await writes.correct(
      { bookingId: booking.bookingId, customer: changes },
      { fieldCodes: ["bad_customer"] }
    );
    setBusy(false);
    if (outcome.kind === "done") return onClose();
    focusNext.current = focused;
    if (outcome.kind === "error" && outcome.code === "bad_customer") {
      // The code does not say which field: the phone before the e-mail, the name when no contact was changed.
      fail("phone" in changes ? "phone" : "email" in changes ? "email" : "name", outcome.message);
    }
  };

  const field = (key: keyof Fields) => {
    const wrong = error?.field === key;
    const described = [wrong && `${id}-error`, key === "email" && emailReplaced && `${id}-email`];
    return {
      ref: inputs[key],
      name: `flowko-desk-correct-${key}`,
      value: valueOf(key),
      disabled: busy,
      autoComplete: "off",
      "aria-invalid": wrong || undefined,
      "aria-describedby": described.filter(Boolean).join(" ") || undefined,
      onChange: (e: { target: { value: string } }) => {
        const text = e.target.value;
        setEdits((current) => ({ ...current, [key]: { text, from: current[key]?.from ?? stored[key] } }));
      },
    };
  };

  return (
    <form
      ref={panelRef}
      noValidate
      data-testid="desk-correct-panel"
      className="border-default bg-muted flex flex-col gap-3 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}>
      <h3 ref={titleRef} tabIndex={-1} className="text-emphasis text-sm font-semibold outline-none">
        {t("flowko_desk_correct")}
      </h3>
      <TextField label={t("flowko_desk_customer_name")} maxLength={80} {...field("name")} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField type="tel" label={t("flowko_desk_customer_phone")} maxLength={32} {...field("phone")} />
        <TextField type="email" label={t("flowko_desk_customer_email")} maxLength={254} {...field("email")} />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-error text-sm">
          {t(error.message)}
        </p>
      )}
      <p className="text-subtle text-xs">{t("flowko_desk_correct_hint")}</p>
      {emailReplaced && (
        <p id={`${id}-email`} className="text-attention text-xs">
          {t("flowko_desk_correct_email_hint")}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button color="secondary" disabled={busy} onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={busy} loading={busy}>
          {t("flowko_desk_correct_save")}
        </Button>
      </div>
    </form>
  );
}
