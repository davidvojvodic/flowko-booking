// Flowko U41: the salon's privacy notice in „Spletne rezervacije“: a link to it or its text. What was typed under one
// choice stays while the owner looks at the other; only the chosen one is saved, and an empty one is none.
import {
  PRIVACY_TEXT_MAX,
  type PrivacyNotice,
  privacyNoticeSchema,
} from "@calcom/lib/flowkoBusiness/privacyNotice";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Input, TextArea } from "@calcom/ui/components/form";
import { RadioField, RadioGroup } from "@calcom/ui/components/radio";
import { type RefCallback, useId } from "react";

type Kind = PrivacyNotice["kind"];
export type PrivacyNoticeValues = { kind: Kind; url: string; text: string };

const CHOICES: { kind: Kind; label: string }[] = [
  { kind: "link", label: "flowko_online_settings_privacy_link" },
  { kind: "text", label: "flowko_online_settings_privacy_text" },
];

export const toPrivacyNoticeValues = (notice: PrivacyNotice | null): PrivacyNoticeValues => ({
  kind: notice?.kind ?? "link",
  url: notice?.kind === "link" ? notice.url : "",
  text: notice?.kind === "text" ? notice.text : "",
});

/** What is saved, or "invalid" when the chosen one breaks its rule (the field then says which). */
export function toPrivacyNotice({ kind, url, text }: PrivacyNoticeValues): PrivacyNotice | null | "invalid" {
  if ((kind === "link" ? url : text).trim() === "") return null;
  const parsed = privacyNoticeSchema.safeParse(kind === "link" ? { kind, url } : { kind, text });
  return parsed.success ? parsed.data : "invalid";
}

export function PrivacyNoticeField(props: {
  value: PrivacyNoticeValues;
  onChange: (value: PrivacyNoticeValues) => void;
  invalid: boolean;
  fieldRef: RefCallback<HTMLElement>;
}) {
  const { t } = useLocale();
  const { value, onChange, invalid } = props;
  const id = useId();
  const field = {
    ref: props.fieldRef,
    id: `${id}-field`,
    "aria-labelledby": `${id}-title`,
    "aria-invalid": invalid,
    "aria-describedby": invalid ? `${id}-error` : undefined,
  };
  return (
    <>
      <div>
        <h3 id={`${id}-title`} className="text-emphasis text-base font-semibold">
          {t("flowko_online_privacy")}
        </h3>
        <p className="text-subtle text-sm">{t("flowko_online_settings_privacy_note")}</p>
      </div>
      <RadioGroup
        value={value.kind}
        aria-labelledby={`${id}-title`}
        onValueChange={(kind) => onChange({ ...value, kind: kind === "text" ? "text" : "link" })}
        className="flex flex-wrap gap-x-6">
        {CHOICES.map(({ kind, label }) => (
          <RadioField
            key={kind}
            id={`${id}-${kind}`}
            value={kind}
            className="items-center"
            label={<span className="flex min-h-11 items-center">{t(label)}</span>}
          />
        ))}
      </RadioGroup>
      <div>
        {value.kind === "link" ? (
          <Input
            {...field}
            type="url"
            className="h-11"
            value={value.url}
            onChange={(event) => onChange({ ...value, url: event.target.value })}
          />
        ) : (
          <TextArea
            {...field}
            rows={10}
            value={value.text}
            onChange={(event) => onChange({ ...value, text: event.target.value })}
          />
        )}
        {invalid && (
          <p id={`${id}-error`} role="alert" className="text-error mt-2 text-sm">
            {value.kind === "link"
              ? t("flowko_online_settings_privacy_https")
              : t("max_limit_allowed_hint", { limit: PRIVACY_TEXT_MAX })}
          </p>
        )}
      </div>
    </>
  );
}
