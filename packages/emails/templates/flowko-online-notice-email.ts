// Flowko U41: the mail to the salon when a customer has booked a visit on the page. It goes to the address the service
// chose (salonMail.ts), comes from the product like the cancel notice, and an answer goes to the customer. It says who,
// what, with whom and when; there is nothing to confirm, the visit is in the calendar. Slovene explicitly (the business has
// no locale field). The customer's name is text everywhere: no link is made of it, and React escapes it once in the HTML.
import { getTranslation } from "@calcom/i18n/server";
import { EMAIL_FROM_NAME } from "@calcom/lib/constants";
import type { TFunction } from "i18next";
import renderEmail from "../src/renderEmail";
import BaseEmail from "./_base-email";

export type FlowkoOnlineNoticeMail = {
  /** The address only: no display name. */
  to: string;
  /** The customer's e-mail. */
  replyTo: string;
  customerName: string;
  customerPhone: string;
  /** Distinct, in the order they are done. */
  serviceNames: string[];
  workerName: string;
  /** In the salon's time zone, for the subject: „petek, 15. januar“. */
  day: string;
  /** „petek, 15. januar 2027“ */
  date: string;
  /** „13:00“ */
  start: string;
  end: string;
};

/** One line of the mail: „Stranka“ and the name. */
export type FlowkoOnlineNoticeLine = { label: string; value: string };

const RAW = { interpolation: { escapeValue: false } } as const;

export default class FlowkoOnlineNoticeEmail extends BaseEmail {
  notice: FlowkoOnlineNoticeMail;
  /** The service always sends "sl"; "en" is there for the tests. */
  locale: "sl" | "en";

  constructor(notice: FlowkoOnlineNoticeMail, locale: "sl" | "en" = "sl") {
    super();
    this.name = "FLOWKO_ONLINE_NOTICE_EMAIL";
    this.notice = notice;
    this.locale = locale;
  }

  protected async getNodeMailerPayload(): Promise<Record<string, unknown>> {
    const { to, replyTo, serviceNames, day, start } = this.notice;
    const t = await getTranslation(this.locale, "common");
    const subject = t("flowko_mail_online_new_subject", {
      services: serviceNames.join(", "),
      date: day,
      time: start,
      ...RAW,
    });
    const lines = this.lines(t);
    const note = t("flowko_mail_online_new_in_calendar");
    return {
      to,
      from: `${EMAIL_FROM_NAME} <${this.getMailerOptions().from}>`,
      replyTo,
      subject,
      html: await renderEmail("FlowkoOnlineNoticeEmail", { language: t, subject, lines, note }),
      text: [lines.map(({ label, value }) => `${label}: ${value}`).join("\n"), note].join("\n\n"),
    };
  }

  private lines(t: TFunction): FlowkoOnlineNoticeLine[] {
    const { customerName, customerPhone, serviceNames, workerName, date, start, end } = this.notice;
    return [
      { label: t("flowko_cancel_notice_customer"), value: customerName },
      { label: t("flowko_cancel_notice_phone"), value: customerPhone },
      { label: t("flowko_cancel_notice_services"), value: serviceNames.join(", ") },
      { label: t("flowko_mail_online_new_worker"), value: workerName },
      {
        label: t("flowko_cancel_notice_when"),
        value: t("flowko_cancel_notice_when_value", { date, start, end, ...RAW }),
      },
    ];
  }
}
