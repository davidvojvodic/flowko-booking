// Flowko U41: name, phone and e-mail, and the button that books. What is wrong is said at the field, by the same rules
// as the server's (checkDetails.ts). What is typed lives in memory only.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { type FormEvent, type InputHTMLAttributes, type ReactNode, useEffect, useRef, useState } from "react";
import type { Details, DetailsProblems } from "./checkDetails";
import { PhoneText } from "./PhoneText";
import { FOCUS, MAIN_BUTTON } from "./theme";

/** Why a visit was not booked, when the customer stays at the form. */
export type FormRefusal = "failed" | "limit" | "notNow";

type Field = InputHTMLAttributes<HTMLInputElement> & { name: keyof Details };
const FIELDS: Field[] = [
  { name: "name", type: "text", autoComplete: "name", autoCapitalize: "words" },
  { name: "phone", type: "tel", inputMode: "tel", autoComplete: "tel" },
  { name: "email", type: "email", inputMode: "email", autoComplete: "email", autoCapitalize: "none" },
];
const PROBLEM_KEYS: Record<keyof Details, Record<"missing" | "wrong", string>> = {
  name: { missing: "flowko_online_name_missing", wrong: "flowko_online_name_missing" },
  phone: { missing: "flowko_online_phone_missing", wrong: "flowko_online_phone_wrong" },
  email: { missing: "flowko_online_email_missing", wrong: "flowko_online_email_wrong" },
};
const LABEL_KEYS: Record<keyof Details, string> = {
  name: "flowko_online_name",
  phone: "flowko_online_phone",
  email: "flowko_online_email",
};
/** Filled in by machines only. Its name means nothing to a browser or a password manager, so neither fills it in. */
const HIDDEN_NAME = "message";

/** null = the rules did not load; then the server alone decides. */
const loadCheck = () => import("./checkDetails").then((rules) => rules.checkDetails).catch(() => null);

function Refusal({ code, phone }: { code: FormRefusal; phone: string | null }) {
  const { t } = useLocale();
  const key = code === "limit" ? "flowko_online_limit" : "flowko_online_not_now";
  return (
    <p role="alert" className="text-emphasis">
      {code === "failed" || phone === null ? (
        t("flowko_online_save_failed")
      ) : (
        <PhoneText phone={phone} sentence={(number) => t(key, { phone: number, ...RAW })} />
      )}
    </p>
  );
}

export function DetailsForm(props: {
  details: Details;
  onChange: (change: Partial<Details>) => void;
  busy: boolean;
  onBook: (details: Details, website: string) => void;
  refusal: FormRefusal | null;
  /** The salon's number. */
  phone: string | null;
  /** Flowko U42: the link in the confirmation will move this visit too. */
  canMove: boolean;
  /** What stands between the fields and the button. */
  children: ReactNode;
}) {
  const { t } = useLocale();
  const { details, busy, refusal } = props;
  const emailNote = t(props.canMove ? "flowko_online_move_email_note" : "flowko_online_email_note");
  const [problems, setProblems] = useState<DetailsProblems>({});
  const form = useRef<HTMLFormElement>(null);
  const toFirstProblem = useRef(false);

  // The rules are there by the time the three fields are filled in.
  useEffect(() => void loadCheck(), []);
  useEffect(() => {
    if (!toFirstProblem.current) return;
    toFirstProblem.current = false;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [problems]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    // Read from the fields: a browser that fills them in does not always tell the page.
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const typed: Details = { name: text("name"), phone: text("phone"), email: text("email") };
    props.onChange(typed);
    const check = await loadCheck();
    const found = check?.(typed) ?? {};
    toFirstProblem.current = true;
    setProblems(found);
    if (Object.keys(found).length === 0) props.onBook(typed, text(HIDDEN_NAME));
  }

  return (
    <form ref={form} noValidate onSubmit={onSubmit} aria-busy={busy} className="flex flex-col gap-5">
      {FIELDS.map((field) => {
        const id = `flowko-online-${field.name}`;
        const problem = problems[field.name];
        const note = field.name === "email" ? emailNote : null;
        const describedBy = [problem && `${id}-problem`, note && `${id}-note`].filter(Boolean).join(" ");
        return (
          <div key={field.name}>
            <label htmlFor={id} className="text-emphasis mb-1.5 block font-medium">
              {t(LABEL_KEYS[field.name])}
            </label>
            <input
              {...field}
              id={id}
              spellCheck={false}
              aria-required
              aria-invalid={problem !== undefined}
              aria-describedby={describedBy || undefined}
              value={details[field.name]}
              onChange={(event) => {
                props.onChange({ [field.name]: event.target.value });
                setProblems((current) => ({ ...current, [field.name]: undefined }));
              }}
              className={classNames(
                // 16 px: a phone zooms in on a field with smaller letters
                "bg-default text-emphasis min-h-12 w-full scroll-mt-24 rounded-[10px] border px-3 text-base transition-colors duration-150 motion-reduce:transition-none",
                problem ? "border-error" : "border-emphasis",
                FOCUS
              )}
            />
            {problem && (
              <p id={`${id}-problem`} role="alert" className="text-error mt-1.5 text-sm">
                {t(PROBLEM_KEYS[field.name][problem])}
              </p>
            )}
            {note && (
              <p id={`${id}-note`} className="text-subtle mt-1.5 text-sm">
                {note}
              </p>
            )}
          </div>
        );
      })}
      {props.children}
      {refusal && <Refusal code={refusal} phone={props.phone} />}
      <button
        type="submit"
        // not `disabled`: the button keeps the focus while the visit is on its way
        aria-disabled={busy || undefined}
        className={classNames(MAIN_BUTTON, "w-full", busy && "cursor-default opacity-70")}>
        {t(busy ? "flowko_online_booking" : "flowko_online_book")}
      </button>
      <div aria-hidden="true" className="sr-only">
        <input
          type="text"
          name={HIDDEN_NAME}
          tabIndex={-1}
          autoComplete="off"
          data-1p-ignore=""
          data-bwignore=""
          data-lpignore="true"
          data-form-type="other"
        />
      </div>
    </form>
  );
}
