// Flowko U41: the HTML of the mail to the salon for a visit booked on the page and, since U42, for one a customer has moved:
// the same lines as its plain text; no logo, no link, no remote font.
import type { TFunction } from "i18next";
import type { FlowkoOnlineNoticeLine } from "../../templates/flowko-online-notice-email";
import { BaseEmailHtml, getEmailLang } from "../components";

const paragraph = { fontWeight: 400, lineHeight: "24px" } as const;

export const FlowkoOnlineNoticeEmail = (
  props: {
    language: TFunction;
    subject: string;
    lines: FlowkoOnlineNoticeLine[];
    note: string;
  } & Partial<React.ComponentProps<typeof BaseEmailHtml>>
) => (
  <BaseEmailHtml lang={getEmailLang(props.language)} subject={props.subject}>
    {props.lines.map(({ label, value }) => (
      <p key={label} style={paragraph}>
        <span style={{ fontWeight: 600 }}>{label}:</span> {value}
      </p>
    ))}
    <p style={paragraph}>{props.note}</p>
  </BaseEmailHtml>
);
