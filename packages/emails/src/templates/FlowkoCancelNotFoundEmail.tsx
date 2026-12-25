// Flowko U41: the HTML of `FlowkoCancelNotFoundEmail`: the same sentences as its plain text; no logo, no remote font.
import type { TFunction } from "i18next";

import { BaseEmailHtml, getEmailLang } from "../components";

export const FlowkoCancelNotFoundEmail = (
  props: { language: TFunction; subject: string; text: string } & Partial<
    React.ComponentProps<typeof BaseEmailHtml>
  >
) => (
  <BaseEmailHtml lang={getEmailLang(props.language)} subject={props.subject}>
    <p style={{ fontWeight: 400, lineHeight: "24px" }}>{props.text}</p>
  </BaseEmailHtml>
);
