// Flowko U41: what the salon gets when a customer sent the form without the e-mail and no visit, or not clearly one, was
// found: nothing is cancelled, and everything that was typed, so that a person can look into it. From the product, as
// the notice about a cancelled visit (flowko-cancel-notice-email.ts), answering to the typed address. Slovene.
import type { TFunction } from "i18next";

import { getTranslation } from "@calcom/i18n/server";
import { EMAIL_FROM_NAME } from "@calcom/lib/constants";

import renderEmail from "../src/renderEmail";
import BaseEmail from "./_base-email";

export type FlowkoCancelCheckMail = {
  /** The address only: the business's e-mail or, with `ownerFallback`, the owner's login e-mail. */
  to: string;
  ownerFallback: boolean;
  /** As typed. */
  name: string;
  email: string;
  /** „petek, 15. januar“ and „petek, 15. januar 2027“, with „13:00“. */
  visit: string;
  date: string;
  time: string;
  /** The day on the calendar. */
  dayUrl: string;
};

const RAW = { interpolation: { escapeValue: false } } as const;

/** The typed values, each with its name on the form. */
export function cancelCheckLines(mail: FlowkoCancelCheckMail, t: TFunction): Array<[string, string]> {
  return [
    [t("flowko_online_cancel_name"), mail.name],
    [t("flowko_online_cancel_email"), mail.email],
    [
      t("flowko_online_cancel_when"),
      t("flowko_online_visit_when", { date: mail.date, time: mail.time, ...RAW }),
    ],
  ];
}

export default class FlowkoCancelCheckEmail extends BaseEmail {
  mail: FlowkoCancelCheckMail;

  constructor(mail: FlowkoCancelCheckMail) {
    super();
    this.name = "FLOWKO_CANCEL_CHECK_EMAIL";
    this.mail = mail;
  }

  protected async getNodeMailerPayload(): Promise<Record<string, unknown>> {
    const { to, email, visit, time, dayUrl, ownerFallback } = this.mail;
    const t = await getTranslation("sl", "common");
    const subject = t("flowko_online_check_subject", { date: visit, time, ...RAW });
    const lines = cancelCheckLines(this.mail, t);
    return {
      to,
      from: `${EMAIL_FROM_NAME} <${this.getMailerOptions().from}>`,
      replyTo: email,
      subject,
      html: await renderEmail("FlowkoCancelCheckEmail", {
        language: t,
        subject,
        lines,
        dayUrl,
        ownerFallback,
      }),
      text: [
        t("flowko_online_check_body"),
        lines.map(([label, value]) => `${label}: ${value}`).join("\n"),
        `${t("flowko_cancel_notice_open_day")}: ${dayUrl}`,
        t("flowko_cancel_notice_reply_hint"),
        ...(ownerFallback ? [t("flowko_cancel_notice_footer_fallback")] : []),
      ].join("\n\n"),
    };
  }
}
