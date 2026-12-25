// Flowko U42: the mail to the salon when a customer has moved a visit by the link. It goes to the address the service chose
// (salonMail.ts), comes from the product like the notice of a new online visit, and an answer goes to the customer. The
// subject says from when to when already, always with both days. Slovene explicitly (the business has no locale field).
// The customer's name is text everywhere: no link is made of it, and React escapes it once in the HTML.
import { getTranslation } from "@calcom/i18n/server";
import { EMAIL_FROM_NAME } from "@calcom/lib/constants";
import { fullVisitDate, shortVisitDate } from "@calcom/lib/flowkoBusiness/visitDate";
import type { LocalDate } from "@calcom/lib/flowkoSalon";
import type { TFunction } from "i18next";
import renderEmail from "../src/renderEmail";
import BaseEmail from "./_base-email";
import type { FlowkoOnlineNoticeLine } from "./flowko-online-notice-email";

/** Where a visit stands, in the salon's time zone; the times as „13:00“. */
export type FlowkoVisitTime = { date: LocalDate; start: string; end: string };

export type FlowkoMoveNoticeMail = {
  /** The address only: no display name. */
  to: string;
  /** The customer's e-mail; null = there is none. */
  replyTo: string | null;
  customerName: string;
  customerPhone: string | null;
  /** Distinct, in the order they are done. */
  serviceNames: string[];
  workerName: string;
  /** Of this move, whatever has happened to the visit since. */
  from: FlowkoVisitTime;
  now: FlowkoVisitTime;
};

const RAW = { interpolation: { escapeValue: false } } as const;
const short = ({ date, start }: FlowkoVisitTime) => `${shortVisitDate(date)} ${start}`;

export default class FlowkoMoveNoticeEmail extends BaseEmail {
  notice: FlowkoMoveNoticeMail;
  /** The service always sends "sl"; "en" is there for the tests. */
  locale: "sl" | "en";

  constructor(notice: FlowkoMoveNoticeMail, locale: "sl" | "en" = "sl") {
    super();
    this.name = "FLOWKO_MOVE_NOTICE_EMAIL";
    this.notice = notice;
    this.locale = locale;
  }

  protected async getNodeMailerPayload(): Promise<Record<string, unknown>> {
    const { to, replyTo, customerName, from, now } = this.notice;
    const t = await getTranslation(this.locale, "common");
    const times = { from: short(from), to: short(now) };
    const subject = t("flowko_mail_move_subject", { name: customerName, ...times, ...RAW });
    const lines = this.lines(t);
    const note = t("flowko_mail_move_in_calendar");
    return {
      to,
      from: `${EMAIL_FROM_NAME} <${this.getMailerOptions().from}>`,
      ...(replyTo !== null && { replyTo }),
      subject,
      html: await renderEmail("FlowkoOnlineNoticeEmail", { language: t, subject, lines, note }),
      text: [lines.map(({ label, value }) => `${label}: ${value}`).join("\n"), note].join("\n\n"),
    };
  }

  private lines(t: TFunction): FlowkoOnlineNoticeLine[] {
    const { customerName, customerPhone, serviceNames, workerName, from, now } = this.notice;
    const when = ({ date, start, end }: FlowkoVisitTime) =>
      t("flowko_cancel_notice_when_value", { date: fullVisitDate(date, this.locale), start, end, ...RAW });
    return [
      { label: t("flowko_cancel_notice_customer"), value: customerName },
      ...(customerPhone === null ? [] : [{ label: t("flowko_cancel_notice_phone"), value: customerPhone }]),
      { label: t("flowko_cancel_notice_services"), value: serviceNames.join(", ") },
      { label: t("flowko_mail_online_new_worker"), value: workerName },
      { label: t("flowko_mail_move_from"), value: when(from) },
      { label: t("flowko_mail_move_to"), value: when(now) },
    ];
  }
}
