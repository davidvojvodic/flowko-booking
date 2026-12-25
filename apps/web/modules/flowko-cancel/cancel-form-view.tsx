// Flowko U41: /<business>/odpoved, cancelling without the e-mail: name, e-mail and the time of the visit. The page never
// says whether there is such a visit, only that the answer comes by e-mail; the server answers the same either way. What
// was typed lives in the form only and is gone with it.
"use client";

import type { CancelFormAnswer } from "@calcom/lib/flowkoBusiness/cancelForm";
import type { OnlineSalon } from "@calcom/lib/flowkoBusiness/online";
import { isCancelName, looksLikeEmail } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import type { FormEvent, HTMLInputTypeAttribute } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { FOCUS } from "../flowko-online/theme";
import { PhoneSentence } from "./PhoneSentence";
import { CANCEL_BUTTON, HEADING, SalonPage } from "./SalonPage";

const FIELDS = ["name", "email", "when"] as const;
type FieldName = (typeof FIELDS)[number];
type Outcome = CancelFormAnswer["code"] | "email" | "failed";

const INPUTS: Record<
  FieldName,
  { type: HTMLInputTypeAttribute; autoComplete: string; isValid: (value: string) => boolean }
> = {
  name: { type: "text", autoComplete: "name", isValid: isCancelName },
  email: { type: "email", autoComplete: "email", isValid: looksLikeEmail },
  when: { type: "datetime-local", autoComplete: "off", isValid: (value) => value !== "" },
};

const LABEL = {
  name: "flowko_online_cancel_name",
  email: "flowko_online_cancel_email",
  when: "flowko_online_cancel_when",
} as const;
const MISSING = {
  name: "flowko_online_cancel_name_missing",
  email: "flowko_online_cancel_email_missing",
  when: "flowko_online_cancel_when_missing",
} as const;

/** „email“ = an address the server does not take, although it looked like one here. */
async function sendForm(slug: string, values: Record<FieldName, string>): Promise<Outcome> {
  const [date, time] = values.when.split("T");
  try {
    const response = await fetch("/api/flowko/odpoved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, name: values.name, email: values.email, date, time }),
    });
    const { code } = await response.json();
    if (code === "received" || code === "past" || code === "off") return code;
    if (code === "too_many") return "off";
    return code === "bad_request" ? "email" : "failed";
  } catch {
    return "failed";
  }
}

function Received({ phone }: { phone: string | null }) {
  const { t } = useLocale();
  const answer = useRef<HTMLDivElement>(null);
  // The button that was tapped is gone: the answer takes the focus, so it is read out.
  useEffect(() => answer.current?.focus(), []);
  return (
    <div ref={answer} tabIndex={-1} data-testid="flowko-cancel-received" className="outline-none">
      <p>{t("flowko_online_cancel_received")}</p>{" "}
      {phone !== null && <PhoneSentence textKey="flowko_online_cancel_no_receipt" phone={phone} />}
    </div>
  );
}

function Problem({ outcome, phone }: { outcome: Outcome; phone: string | null }) {
  const { t } = useLocale();
  if (outcome === "off") {
    return (
      <div role="alert">
        <p>{t("flowko_online_cancel_unavailable")}</p>{" "}
        {phone !== null && <PhoneSentence textKey="flowko_online_call_us" phone={phone} />}
      </div>
    );
  }
  return (
    <p role="alert" className="text-[#811d1d]">
      {t(outcome === "past" ? "flowko_online_visit_started" : "flowko_online_cancel_failed")}
    </p>
  );
}

export default function CancelFormView({ salon, slug }: { salon: OnlineSalon; slug: string }) {
  const { t } = useLocale();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [missing, setMissing] = useState<FieldName[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [sending, setSending] = useState(false);

  const input = (field: FieldName) => form.current?.elements.namedItem(field) as HTMLInputElement;
  function say(fields: FieldName[]) {
    setMissing(fields);
    input(fields[0]).focus();
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const values = {
      name: input("name").value.trim(),
      email: input("email").value.trim(),
      when: input("when").value,
    };
    setOutcome(null);
    const wrong = FIELDS.filter((field) => !INPUTS[field].isValid(values[field]));
    if (wrong.length > 0) return say(wrong);
    setSending(true);
    const result = await sendForm(slug, values);
    setSending(false);
    if (result === "email") say(["email"]);
    else setOutcome(result);
  }

  return (
    <SalonPage salon={salon}>
      <h2 className={HEADING}>{t("flowko_online_cancel_title")}</h2>
      {outcome === "received" ? (
        <Received phone={salon.phone} />
      ) : (
        <form
          ref={form}
          noValidate
          onSubmit={(event) => void send(event)}
          className="flex w-full flex-col gap-5">
          {FIELDS.map((field) => {
            const isMissing = missing.includes(field);
            return (
              <div key={field} className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-${field}`} className="text-emphasis font-medium">
                  {t(LABEL[field])}
                </label>
                <input
                  id={`${id}-${field}`}
                  name={field}
                  type={INPUTS[field].type}
                  autoComplete={INPUTS[field].autoComplete}
                  required
                  aria-invalid={isMissing || undefined}
                  aria-describedby={isMissing ? `${id}-${field}-missing` : undefined}
                  onChange={() => setMissing((fields) => fields.filter((other) => other !== field))}
                  className={`border-default bg-default text-emphasis min-h-12 w-full min-w-0 appearance-none rounded-[10px] border px-3 text-left text-base aria-[invalid=true]:border-[#811d1d] ${FOCUS}`}
                />
                {isMissing && (
                  <p id={`${id}-${field}-missing`} className="text-sm text-[#811d1d]">
                    {t(MISSING[field])}
                  </p>
                )}
              </div>
            );
          })}
          <div className="flex flex-col gap-2">
            <button
              type="submit"
              aria-disabled={sending || undefined}
              className={`${CANCEL_BUTTON} sm:self-start`}>
              {t("flowko_online_cancel_confirm")}
            </button>
            <p className="text-subtle text-sm">{t("flowko_online_cancel_note")}</p>
          </div>
          {outcome !== null && <Problem outcome={outcome} phone={salon.phone} />}
        </form>
      )}
    </SalonPage>
  );
}
