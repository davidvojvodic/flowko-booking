// Flowko U41: the HTML of `FlowkoCancelCheckEmail`: the same content as its plain text; no logo, no remote font. What was
// typed goes straight into JSX: React escapes it once.
import type { TFunction } from "i18next";

import { BaseEmailHtml, CallToAction, getEmailLang } from "../components";

const paragraph = { fontWeight: 400, lineHeight: "24px" } as const;

export const FlowkoCancelCheckEmail = (
  props: {
    language: TFunction;
    subject: string;
    lines: Array<[string, string]>;
    dayUrl: string;
    ownerFallback: boolean;
  } & Partial<React.ComponentProps<typeof BaseEmailHtml>>
) => {
  const t = props.language;
  return (
    <BaseEmailHtml lang={getEmailLang(t)} subject={props.subject}>
      <p>
        <strong>{t("flowko_online_check_body")}</strong>
      </p>
      {props.lines.map(([label, value]) => (
        <p key={label} style={paragraph}>
          <span style={{ fontWeight: 600 }}>{label}:</span> {value}
        </p>
      ))}
      <CallToAction label={t("flowko_cancel_notice_open_day")} href={props.dayUrl} />
      <p style={paragraph}>{t("flowko_cancel_notice_reply_hint")}</p>
      {props.ownerFallback ? <p style={paragraph}>{t("flowko_cancel_notice_footer_fallback")}</p> : null}
    </BaseEmailHtml>
  );
};
