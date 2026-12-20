// Flowko U32d: „Popravi podatke“ in the booking details sheet: the customer's name, phone and e-mail with today's
// values, a form like the move panel. Saving changes this appointment only and mails nobody. A field left alone follows
// the calendar, so another desk's correction meanwhile is not overwritten with an old value. Clearing both contacts is
// refused unless the customer has a name only already (the server checks it again).
import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Button } from "@calcom/ui/components/button";
import { TextField } from "@calcom/ui/components/form";
import { useEffect, useRef, useState } from "react";
import { useDeskContext } from "./DeskContext";
import { useDeskWrites } from "./useDeskWrites";

type Fields = { name: string; phone: string; email: string };

export function CorrectCustomerPanel(props: { booking: DeskBooking; onClose: () => void }) {
  const { t } = useLocale();
  const writes = useDeskWrites(useDeskContext());
  const { booking, onClose } = props;
  const { customer } = booking;
  const [edits, setEdits] = useState<Partial<Fields>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fields: Fields = {
    name: customer.name,
    phone: customer.phone ?? "",
    email: customer.email ?? "",
    ...edits,
  };

  // As the move panel: into view, and the focus on the heading, so Tab goes straight to the first field.
  const panelRef = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    panelRef.current?.scrollIntoView?.({ block: "nearest" });
    titleRef.current?.focus();
  }, []);

  const save = async () => {
    const name = fields.name.trim();
    const phone = fields.phone.trim() || null;
    const email = fields.email.trim() || null;
    if (name === "") return setError("flowko_desk_required_name");
    if (!phone && !email && (customer.phone || customer.email)) {
      return setError("flowko_desk_required_contact");
    }
    setError(null);
    setBusy(true);
    const outcome = await writes.correct(
      { bookingId: booking.bookingId, customer: { name, phone, email } },
      { fieldCodes: ["bad_customer"] }
    );
    setBusy(false);
    if (outcome.kind === "done") onClose();
    else if (outcome.kind === "error" && outcome.code === "bad_customer") setError(outcome.message);
  };

  const field = (key: keyof Fields) => ({
    name: `flowko-desk-correct-${key}`,
    value: fields[key],
    autoComplete: "off",
    onChange: (e: { target: { value: string } }) =>
      setEdits((current) => ({ ...current, [key]: e.target.value })),
  });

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
        <p role="alert" className="text-error text-sm">
          {t(error)}
        </p>
      )}
      <p className="text-subtle text-xs">{t("flowko_desk_correct_hint")}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button color="secondary" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={busy} loading={busy}>
          {t("flowko_desk_correct_save")}
        </Button>
      </div>
    </form>
  );
}
