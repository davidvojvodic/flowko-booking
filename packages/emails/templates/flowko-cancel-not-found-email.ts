// Flowko U41: the receipt after the form without the e-mail found no visit: it came in, nothing is cancelled, and whom to
// call. From the salon, answering to its e-mail when it has one. It can reach somebody who never sent the form, so it
// holds the time that was typed and never the name. Slovene, as every mail to a customer.
import type { TFunction } from "i18next";

import { getTranslation } from "@calcom/i18n/server";
import type { ReceiptTimes } from "@calcom/lib/flowkoBusiness/receiptTimes";

import { businessFromName, flowkoReplyToHeader } from "../lib/flowkoSender";
import renderEmail from "../src/renderEmail";
import BaseEmail from "./_base-email";

export type FlowkoCancelNotFoundMail = {
  /** The typed address. */
  to: string;
  salon: { name: string; phone: string | null; email: string | null };
  times: ReceiptTimes;
};

const RAW = { interpolation: { escapeValue: false } } as const;

export default class FlowkoCancelNotFoundEmail extends BaseEmail {
  mail: FlowkoCancelNotFoundMail;

  constructor(mail: FlowkoCancelNotFoundMail) {
    super();
    this.name = "FLOWKO_CANCEL_NOT_FOUND_EMAIL";
    this.mail = mail;
  }

  protected async getNodeMailerPayload(): Promise<Record<string, unknown>> {
    const { to, salon } = this.mail;
    const t = await getTranslation("sl", "common");
    const subject = t("flowko_online_receipt_none_subject", { name: salon.name, ...RAW });
    const text = this.body(t);
    return {
      to,
      from: `${businessFromName(salon.name)} <${this.getMailerOptions().from}>`,
      ...flowkoReplyToHeader({ flowkoBusiness: salon }),
      subject,
      html: await renderEmail("FlowkoCancelNotFoundEmail", { language: t, subject, text }),
      text,
    };
  }

  private body(t: TFunction): string {
    const { salon, times } = this.mail;
    const receipt = t("flowko_online_receipt_none", { ...times, ...RAW });
    return salon.phone === null
      ? receipt
      : `${receipt} ${t("flowko_online_call_us", { phone: salon.phone, ...RAW })}`;
  }
}
