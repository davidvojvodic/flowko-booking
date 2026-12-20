// Flowko U28: the booking sheet (R10, R12, R13, R17). Create: worker and start come from the tap; the services are
// chips of what that worker does (tap order = step order, at most 5); „Prosti termini“ from the server; the
// customer from the lookup or typed as „Nova stranka“. Re-enter („Prestavi k drugemu delavcu“): the same sheet
// pre-filled from the old booking (services from `serviceIds` in order, or none with a note when a service was
// deleted; the customer), the worker selectable without the booking's own worker; on save the new booking is
// created FIRST and only then the old one cancelled with „Prestavljeno k: {{name}}“, so the customer's slot is
// never lost; a failed cancel says both bookings exist. `needs_confirm` opens the override dialog (after the
// refetch in useDeskWrites); `in_past` and `bad_customer` show at their fields.
// Flowko U28b (B2): the customer section shows the search first („Ime ali telefon“ + „Nova stranka“); a picked
// customer is a compact card with „Zamenjaj“ (back to the search); „Nova stranka“ reveals the name/phone/e-mail
// fields, pre-filled from the typed text; re-enter opens with the old customer as the card. Save stays disabled
// until a customer is chosen or the new-customer fields are valid. The create payload is unchanged.
// Flowko U28b review fixes: a second „Nova stranka“ only fills empty fields (never blanks typed ones); the new-customer
// fields say what is missing (muted, until a submit); the card is only for a customer the rules accept (else the
// fields, pre-filled, so they stay editable; a server bad_customer on a card opens them too); focus follows the
// section's state (first empty field, „Zamenjaj“, the search).
// Flowko U29e: E8 (R16) each chip shows its price („Barvanje · 45,00 €“, create and re-enter) and „Skupaj: …“ sums
// the chosen priced services, with a note when some have none; the price never goes into the payload. E10.4 (R20)
// „no services“ only once the list is known; while it loads a busy skeleton, on an error the load-error text with
// „Poskusi znova“. E6 (R10) the re-enter cancel carries `handoverToMemberId` (the desk hides that cancel); E10.1 the
// reason and the toasts are built with RAW, so a name such as „Ana & Maja“ is stored and shown once.
// Flowko U32b: re-entering a booking whose customer has a name only needs no phone or e-mail either (`noContact`); a
// new booking still does.
// Flowko U33: a third kind, „Naslednji termin“: a new booking started from a saved one, which stays as it is. Worker,
// services and customer come from it; date and time start empty, the focus is on the date, and another date clears the
// time. A worker who can no longer be booked (locked, no column) is chosen again, also when that is found out on saving;
// a deleted service empties the choice (the hand-over's note), one the worker does not do is left out with its own note
// and comes back with a worker who does it, until the services are chosen by hand. A customer with a name only needs a phone or an e-mail here. Saved like
// any new booking; the calendar stays where it is, so the message names the day and the time.
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import dayjs from "@calcom/dayjs";
import type { DeskBooking, DeskColumn } from "@calcom/features/flowkoBusiness/desk";
import { formatHm } from "@calcom/lib/flowkoBusiness/desk";
import { formatPriceCents, priceTotal } from "@calcom/lib/flowkoBusiness/price";
import { localDateSchema, todayIn } from "@calcom/lib/flowkoBusiness/roster";
import type { FitProblem, Ms } from "@calcom/lib/flowkoSalon";
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import classNames from "@calcom/ui/classNames";
import { Button } from "@calcom/ui/components/button";
import { TextField } from "@calcom/ui/components/form";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@calcom/ui/components/sheet";
import { SkeletonText } from "@calcom/ui/components/skeleton";
import { showToast } from "@calcom/ui/components/toast";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";

import { ConfirmProblemsDialog, stepNamesOf } from "./ConfirmProblemsDialog";
import { CustomerCard, CustomerField } from "./CustomerField";
import type { CustomerPrefill } from "./CustomerField";
import { useDeskContext } from "./DeskContext";
import { FreeStartChips } from "./FreeStartChips";
import type { DeskCreateInput, DeskWriteCode } from "./useDeskWrites";
import { useDeskWrites } from "./useDeskWrites";

export type BookingSheetTarget =
  | { kind: "create"; memberId: number; start: Ms }
  | { kind: "reenter"; booking: DeskBooking }
  | { kind: "next"; booking: DeskBooking }; // Flowko U33

/** R10: at most five services per visit (the route's limit). */
export const MAX_SERVICES = 5;
const FIELD_CODES: readonly DeskWriteCode[] = ["in_past", "bad_customer"];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Messages are i18n keys. R17 caps: name 80, phone 32, e-mail 254 (the route refuses longer ones).
// Flowko U28b: the customer part on its own, so Save can wait for a valid customer (B2).
// Flowko U32b: the fields alone are the rules for a name-only booking's re-enter; everyone else needs a contact.
const customerFields = z.object({
  name: z.string().trim().min(1, "flowko_desk_required_name").max(80, "flowko_desk_error_bad_customer"),
  phone: z.string().trim().max(32, "flowko_desk_error_bad_customer"),
  email: z.string().trim().max(254, "flowko_desk_error_bad_customer"),
});
const customerWithContact = customerFields.refine((c) => c.phone !== "" || c.email !== "", {
  message: "flowko_desk_required_contact",
  path: ["phone"],
});

const schema = z.object({
  memberId: z
    .number()
    .nullable()
    // An explicit boolean: a type-predicate refine would narrow the form's type to number (null is its start).
    .refine((v): boolean => v !== null, { message: "flowko_desk_required_worker" }),
  serviceIds: z.array(z.number()).min(1, "flowko_desk_required_services").max(MAX_SERVICES),
  date: z
    .string()
    .refine((v) => localDateSchema.safeParse(v).success, { message: "flowko_desk_required_time" }),
  time: z.string().regex(TIME_RE, "flowko_desk_required_time"),
  customer: customerWithContact,
});
const nameOnlySchema = schema.extend({ customer: customerFields }); // Flowko U32b
type Values = z.infer<typeof schema>;

/** Flowko U28b (B2): search = nothing chosen yet; card = a picked (or the re-entered) customer; new = the fields. */
type CustomerMode = "search" | "card" | "new";
type Customer = { name: string; phone: string | null; email: string | null };
/** Flowko U28b review fixes: where focus goes after a customer-section change (a new object each time). */
type FocusRequest = { to: CustomerMode };

type Pending = { payload: DeskCreateInput; problems: FitProblem[]; googleUnavailable: boolean };

function defaults(target: BookingSheetTarget, timeZone: string, workerGone: boolean): Values {
  if (target.kind === "next") {
    // Flowko U33
    const { customer, serviceIds, memberId } = target.booking;
    return {
      memberId: workerGone ? null : memberId,
      serviceIds: serviceIds ?? [],
      date: "",
      time: "",
      customer: { name: customer.name, phone: customer.phone ?? "", email: customer.email ?? "" },
    };
  }
  const start = target.kind === "create" ? target.start : new Date(target.booking.start).getTime();
  const base = { date: todayIn(timeZone, new Date(start)), time: formatHm(start, timeZone) };
  if (target.kind === "create") {
    return {
      ...base,
      memberId: target.memberId,
      serviceIds: [],
      customer: { name: "", phone: "", email: "" },
    };
  }
  const { customer, serviceIds } = target.booking;
  return {
    ...base,
    memberId: null,
    serviceIds: serviceIds ?? [],
    customer: { name: customer.name, phone: customer.phone ?? "", email: customer.email ?? "" },
  };
}

/** Every column the shown view has (a week repeats the same worker), first occurrence wins. */
function columnsOf(days: Array<{ columns: DeskColumn[] }>): DeskColumn[] {
  const seen = new Map<number, DeskColumn>();
  for (const day of days) for (const c of day.columns) if (!seen.has(c.memberId)) seen.set(c.memberId, c);
  return Array.from(seen.values());
}

export function BookingSheet(props: { target: BookingSheetTarget; onClose: () => void }) {
  const { t } = useLocale();
  const ctx = useDeskContext();
  const writes = useDeskWrites(ctx);
  const { target, onClose } = props;
  const timeZone = ctx.view?.timeZone ?? "UTC";
  // Flowko U29e (E10.4): keep the query, so loading and an error are told apart from „no services“.
  const servicesQuery = trpc.viewer.flowko.business.services.useQuery(undefined, { staleTime: 60_000 });
  const services = servicesQuery.data ?? [];
  const servicesReady = servicesQuery.data !== undefined;
  const servicesFailed = !servicesReady && Boolean(servicesQuery.error);
  const columns = useMemo(() => columnsOf(ctx.view?.days ?? []), [ctx.view]);
  const reenter = target.kind === "reenter" ? target.booking : null;
  const next = target.kind === "next" ? target.booking : null; // Flowko U33

  // Flowko U33: read when the sheet opens, so the day's polling does not change the field under the user's hands.
  const [workerGone, setWorkerGone] = useState(
    () =>
      next !== null &&
      (columns.find((c) => c.memberId === next.memberId)?.locked === true ||
        ctx.actor.choices.find((m) => m.memberId === next.memberId)?.hasColumn === false)
  );
  const [servicesLeftOut, setServicesLeftOut] = useState(false);
  const servicesTouched = useRef(false);

  // Flowko U32b: the old booking's customer has a name only, so the new one may too.
  const nameOnly = reenter !== null && !reenter.customer.phone && !reenter.customer.email;
  const customerSchema = nameOnly ? customerFields : customerWithContact;

  const form = useForm<Values>({
    resolver: zodResolver(nameOnly ? nameOnlySchema : schema),
    defaultValues: defaults(target, timeZone, workerGone),
  });
  const { errors, isSubmitting } = form.formState;
  const memberId = form.watch("memberId");
  const selected = form.watch("serviceIds");
  const [pending, setPending] = useState<Pending | null>(null);
  // Flowko U28: the „Vseeno shrani“ resend runs outside handleSubmit; while it runs, Save and the dialog's confirm
  // are off, so a second tap cannot resend without the override.
  const [busy, setBusy] = useState(false);
  // Flowko U28b (B2): re-enter starts with the old booking's customer as the card; a new booking with the search.
  // Review fix: a re-entered customer the rules refuse (a long name) starts in the editable fields.
  const [customerMode, setCustomerMode] = useState<CustomerMode>(() =>
    !reenter && !next
      ? "search"
      : customerSchema.safeParse(form.getValues("customer")).success
        ? "card"
        : "new"
  );
  const customer = form.watch("customer");
  const customerCheck = customerSchema.safeParse(customer);
  const customerReady = customerMode === "card" || (customerMode === "new" && customerCheck.success);
  // Flowko U32b: what Save would send now is a name only.
  const noContact = nameOnly && customer.phone.trim() === "" && customer.email.trim() === "";
  // Flowko U28b review fix: what the new-customer fields still miss, per field (shown muted until a submit).
  const customerHint = (fields: ReadonlyArray<"name" | "phone" | "email">) =>
    customerCheck.success
      ? undefined
      : customerCheck.error.issues.find((i) => fields.includes(i.path[0] as "name" | "phone" | "email"))
          ?.message;
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLAnchorElement | HTMLButtonElement>(null);

  const workerName = (id: number) =>
    columns.find((c) => c.memberId === id)?.displayName ??
    ctx.actor.choices.find((m) => m.memberId === id)?.displayName ??
    "";
  const offered = services.filter(
    (s) => (memberId !== null && s.workerMemberIds.includes(memberId)) || selected.includes(s.id)
  );
  // Flowko U28: a week view holds one worker's column, so the others come from the member list (those with a column).
  const workerChoices = useMemo(() => {
    const byId = new Map<number, { memberId: number; displayName: string }>();
    for (const c of columns) if (!c.locked) byId.set(c.memberId, c);
    for (const m of ctx.actor.choices) if (m.hasColumn && !byId.has(m.memberId)) byId.set(m.memberId, m);
    return Array.from(byId.values()).filter(
      (c) => c.memberId !== reenter?.memberId && !(workerGone && c.memberId === next?.memberId)
    );
  }, [columns, ctx.actor.choices, reenter?.memberId, workerGone, next?.memberId]);

  // Flowko U33: what the chosen worker does not do leaves the choice, with the note.
  useEffect(() => {
    if (!next || memberId === null || !servicesQuery.data) return;
    const done = servicesQuery.data.filter((s) => s.workerMemberIds.includes(memberId)).map((s) => s.id);
    const wanted = servicesTouched.current ? form.getValues("serviceIds") : (next.serviceIds ?? []);
    const kept = wanted.filter((id) => done.includes(id));
    if (kept.join() !== form.getValues("serviceIds").join()) form.setValue("serviceIds", kept);
    if (kept.length < wanted.length) setServicesLeftOut(true);
    else if (!servicesTouched.current) setServicesLeftOut(false);
  }, [next, memberId, servicesQuery.data, form]);

  const toggle = (id: number) => {
    servicesTouched.current = true; // Flowko U33
    const ids = selected.includes(id)
      ? selected.filter((s) => s !== id)
      : selected.length < MAX_SERVICES
        ? [...selected, id]
        : selected;
    form.setValue("serviceIds", ids, { shouldValidate: form.formState.isSubmitted });
  };

  const setCustomer = (c: Customer) => {
    const opts = { shouldValidate: form.formState.isSubmitted };
    form.setValue("customer.name", c.name, opts);
    form.setValue("customer.phone", c.phone ?? "", opts);
    form.setValue("customer.email", c.email ?? "", opts);
  };
  const toMode = (mode: CustomerMode) => {
    setCustomerMode(mode);
    setFocusRequest({ to: mode });
  };
  const pickCustomer = (c: Customer) => {
    setCustomer(c);
    // Flowko U28b review fix: a customer the rules refuse stays editable instead of a card that cannot be saved.
    toMode(customerSchema.safeParse(form.getValues("customer")).success ? "card" : "new");
  };
  const newCustomer = (prefill: CustomerPrefill) => {
    if (customerMode === "new") {
      // Flowko U28b review fix: already open, so only empty fields take the search text; nothing typed is lost.
      const current = form.getValues("customer");
      setCustomer({
        name: current.name.trim() === "" && prefill.name !== "" ? prefill.name : current.name,
        phone: current.phone.trim() === "" && prefill.phone !== "" ? prefill.phone : current.phone,
        email: current.email,
      });
    } else {
      setCustomer({ name: prefill.name, phone: prefill.phone, email: "" });
    }
    toMode("new");
  };
  const changeCustomer = () => {
    setCustomer({ name: "", phone: "", email: "" });
    form.clearErrors("customer");
    toMode("search");
  };

  // Flowko U28b review fix: after a customer-section change, focus the first empty field („Nova stranka“), the
  // card's „Zamenjaj“ (a picked result) or the search („Zamenjaj“), instead of leaving it on an unmounted button.
  useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.to === "search") searchRef.current?.focus();
    if (focusRequest.to === "card") changeRef.current?.focus();
    if (focusRequest.to === "new") {
      const { name, phone } = form.getValues("customer");
      if (name.trim() === "") form.setFocus("customer.name");
      else if (phone.trim() === "") form.setFocus("customer.phone");
    }
    // Only a new request moves focus; getValues/setFocus are stable form methods.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  async function save(payload: DeskCreateInput) {
    const outcome = await writes.create(payload, {
      fieldCodes: FIELD_CODES,
      toasts: reenter || next ? "errors" : "all",
    });
    if (outcome.kind === "confirm") {
      setPending({ payload, problems: outcome.problems, googleUnavailable: outcome.googleUnavailable });
      return;
    }
    if (outcome.kind === "error") {
      if (outcome.code === "in_past") form.setError("time", { message: outcome.message });
      if (outcome.code === "bad_customer") {
        // Flowko U28b review fix: a refused card opens the fields (values kept) so the desk can correct them.
        if (customerMode === "card") setCustomerMode("new");
        form.setError("customer.name", { message: outcome.message });
      }
      if (next && outcome.code === "worker_locked") {
        // Flowko U33: locked since the sheet opened: the choice opens, everything else stays.
        setWorkerGone(true);
        form.setValue("memberId", null);
      }
      return;
    }
    if (outcome.kind !== "done") return;
    if (reenter) {
      // R12: the new booking exists; only now the old one goes.
      const name = workerName(payload.workerMemberId);
      // Flowko U29e (E6, R10): the marker hides this cancel on the desk. Flowko U29i: the reason stays on the desk record
      // (the cancelled action's details); Cal's cancelled mail never carried it.
      const cancelled = await writes.cancel(
        {
          bookingId: reenter.bookingId,
          reason: t("flowko_desk_reenter_reason", { name, ...RAW }),
          handoverToMemberId: payload.workerMemberId,
        },
        { toasts: "none" }
      );
      if (cancelled.kind === "done") showToast(t("flowko_desk_reentered", { name, ...RAW }), "success");
      else showToast(t("flowko_desk_reenter_both_exist", { name, ...RAW }), "warning");
    }
    if (next) {
      // Flowko U33
      const at = dayjs(payload.start).tz(timeZone);
      const when = { date: at.format("D. M. YYYY"), time: at.format("HH:mm") };
      showToast(t("flowko_desk_next_created", { ...when, ...RAW }), "success");
    }
    onClose();
  }

  async function resendWithOverride(p: Pending) {
    if (busy) return;
    setBusy(true);
    try {
      await save({ ...p.payload, confirmOverride: true });
    } finally {
      setBusy(false);
    }
  }

  const onSubmit = form.handleSubmit(async (values) => {
    if (busy) return;
    let start: Ms;
    try {
      start = wallClockToMs(values.date, values.time, timeZone);
    } catch {
      form.setError("time", { message: "flowko_desk_required_time" });
      return;
    }
    await save({
      workerMemberId: values.memberId as number,
      serviceIds: values.serviceIds,
      start: new Date(start).toISOString(),
      customer:
        nameOnly && !values.customer.phone && !values.customer.email
          ? { name: values.customer.name, noContact: true } // Flowko U32b
          : {
              name: values.customer.name,
              phone: values.customer.phone || null,
              email: values.customer.email || null,
            },
    });
  });

  const fieldError = (key: string | undefined) =>
    key ? (
      <p role="alert" className="text-error mt-1 text-sm">
        {t(key)}
      </p>
    ) : null;
  // Flowko U28b review fix: a muted „what is missing“ line for the new-customer fields (not an alert).
  const hint = (key: string | undefined) =>
    key ? <p className="text-subtle mt-1 text-sm">{t(key)}</p> : null;
  // Flowko U29e (E8, R16): the total of the chosen services that have a price.
  const total = priceTotal(services, selected);
  const pendingServices = pending
    ? pending.payload.serviceIds
        .map((id) => services.find((s) => s.id === id))
        .filter((s): s is (typeof services)[number] => s !== undefined)
    : [];

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          if (!next) return;
          // Flowko U33: the first thing left to choose.
          event.preventDefault();
          form.setFocus(workerGone ? "memberId" : "date");
        }}>
        <form noValidate onSubmit={onSubmit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>
              {t(reenter ? "flowko_desk_reenter" : next ? "flowko_desk_next" : "flowko_desk_book_title")}
            </SheetTitle>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-5">
            {reenter || workerGone ? (
              <div>
                <label
                  htmlFor="flowko-desk-sheet-worker"
                  className="text-emphasis mb-2 block text-sm font-medium">
                  {t("flowko_desk_worker")}
                </label>
                <select
                  id="flowko-desk-sheet-worker"
                  className="border-default bg-default text-emphasis h-10 w-full rounded-md border px-2 text-sm"
                  {...form.register("memberId", {
                    setValueAs: (v) => (v === "" || v === null ? null : Number(v)),
                  })}>
                  <option value="">{t("flowko_desk_choose_worker")}</option>
                  {workerChoices.map((c) => (
                    <option key={c.memberId} value={c.memberId}>
                      {c.displayName}
                    </option>
                  ))}
                </select>
                {fieldError(errors.memberId?.message)}
              </div>
            ) : (
              <p data-testid="desk-sheet-worker" className="text-emphasis text-sm">
                {t("flowko_desk_worker")}:{" "}
                <span className="font-semibold">{memberId !== null && workerName(memberId)}</span>
              </p>
            )}

            <div className="flex flex-col gap-2">
              <span className="text-emphasis text-sm font-medium">{t("flowko_desk_services")}</span>
              {(reenter ?? next)?.serviceIds === null && (
                <p className="text-attention text-sm">{t("flowko_desk_reenter_services_gone")}</p>
              )}
              {/* Flowko U33: always there for the next visit, so a screen reader hears the note when it comes. */}
              {next && (
                <p role="status" className="text-attention text-sm empty:-mt-2">
                  {servicesLeftOut ? t("flowko_desk_next_services_not_done") : null}
                </p>
              )}
              {memberId !== null && servicesReady && offered.length === 0 && (
                <p className="text-subtle text-sm">{t("flowko_desk_services_none")}</p>
              )}
              {servicesFailed && (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-error text-sm">{t("flowko_settings_services_load_error")}</p>
                  <Button color="secondary" onClick={() => void servicesQuery.refetch()}>
                    {t("try_again")}
                  </Button>
                </div>
              )}
              <div
                data-testid="desk-sheet-services"
                aria-busy={!servicesReady && !servicesFailed ? true : undefined}
                className="flex flex-wrap gap-2">
                {!servicesReady && !servicesFailed && (
                  <div data-testid="desk-services-loading" className="flex w-full gap-2">
                    <SkeletonText className="h-10 w-24" />
                    <SkeletonText className="h-10 w-24" />
                  </div>
                )}
                {offered.map((s) => {
                  const order = selected.indexOf(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={order >= 0}
                      onClick={() => toggle(s.id)}
                      className={classNames(
                        "flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm font-medium",
                        order >= 0
                          ? "bg-brand-default text-brand border-brand-default"
                          : "border-default bg-default text-emphasis hover:bg-subtle"
                      )}>
                      {order >= 0 && (
                        <span aria-hidden className="tabular-nums">
                          {order + 1}.
                        </span>
                      )}
                      {/* Flowko U29e final review UI-4: one inline span, so the space before „·“ stays. */}
                      <span>
                        {s.name}
                        {s.priceCents !== null && (
                          <>
                            {" · "}
                            <span data-testid="desk-chip-price" className="tabular-nums">
                              {formatPriceCents(s.priceCents)}
                            </span>
                          </>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              {total.cents !== null && (
                <p data-testid="desk-price-total" className="text-emphasis text-sm font-medium tabular-nums">
                  {t("flowko_desk_price_total", { price: formatPriceCents(total.cents), ...RAW })}
                </p>
              )}
              {total.cents !== null && total.unpriced > 0 && (
                <p className="text-subtle text-xs">{t("flowko_desk_price_partial")}</p>
              )}
              <p className="text-subtle text-xs">{t("flowko_desk_services_hint")}</p>
              {fieldError(errors.serviceIds?.message)}
            </div>

            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  type="date"
                  label={t("date")}
                  {...form.register("date", {
                    // Flowko U33
                    onChange: () => {
                      if (!next) return;
                      form.setValue("time", "");
                      form.clearErrors("time");
                    },
                  })}
                />
                <TextField
                  type="time"
                  label={t("time")}
                  step={(ctx.view?.slotStepMinutes ?? 15) * 60}
                  {...form.register("time")}
                />
              </div>
              {fieldError(errors.date?.message ?? errors.time?.message)}
              <FreeStartChips
                date={form.watch("date")}
                serviceIds={selected}
                memberId={memberId}
                timeZone={timeZone}
                value={form.watch("time")}
                onPick={(time) => form.setValue("time", time, { shouldValidate: form.formState.isSubmitted })}
              />
            </div>

            <div className="flex flex-col gap-3">
              <span className="text-emphasis text-sm font-medium">{t("flowko_desk_customer")}</span>
              {customerMode === "card" ? (
                <CustomerCard
                  customer={{
                    name: customer.name,
                    phone: customer.phone || null,
                    email: customer.email || null,
                  }}
                  onChange={changeCustomer}
                  changeRef={changeRef}
                />
              ) : (
                <CustomerField onPick={pickCustomer} onNew={newCustomer} searchRef={searchRef} />
              )}
              {customerMode === "new" && (
                <>
                  <TextField
                    label={t("flowko_desk_customer_name")}
                    maxLength={80}
                    {...form.register("customer.name")}
                  />
                  {fieldError(errors.customer?.name?.message) ??
                    hint(errors.customer ? undefined : customerHint(["name"]))}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <TextField
                      type="tel"
                      label={t("flowko_desk_customer_phone")}
                      maxLength={32}
                      {...form.register("customer.phone")}
                    />
                    <TextField
                      type="email"
                      label={t("flowko_desk_customer_email")}
                      maxLength={254}
                      {...form.register("customer.email")}
                    />
                  </div>
                  {fieldError(errors.customer?.phone?.message ?? errors.customer?.email?.message) ??
                    hint(
                      errors.customer
                        ? undefined
                        : noContact
                          ? "flowko_desk_no_contact_hint" // Flowko U32b
                          : customerHint(["phone", "email"])
                    )}
                </>
              )}
            </div>
          </SheetBody>
          <SheetFooter>
            <Button color="secondary" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={isSubmitting || busy} disabled={busy || !customerReady}>
              {t("save")}
            </Button>
          </SheetFooter>
        </form>
        <ConfirmProblemsDialog
          open={pending !== null}
          problems={pending?.problems ?? []}
          googleUnavailable={pending?.googleUnavailable ?? false}
          stepNames={stepNamesOf(pendingServices)}
          timeZone={timeZone}
          busy={busy}
          onConfirm={() => {
            if (pending) void resendWithOverride(pending);
          }}
          onClose={() => setPending(null)}
        />
      </SheetContent>
    </Sheet>
  );
}
