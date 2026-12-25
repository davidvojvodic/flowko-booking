// Flowko U41: the two mails after the form without the e-mail found no visit, or not clearly one. The customer's says that
// nothing is cancelled and what to do; it can reach somebody who never sent the form, so it repeats the time and nothing
// else that was typed. The salon's has everything, so that a person can look into it. Neither throws: what does not
// leave is logged by its class only. Server only.
import { sendFlowkoCancelCheckEmail, sendFlowkoCancelNotFoundEmail } from "@calcom/emails/email-manager";
import { WEBAPP_URL } from "@calcom/lib/constants";
import { formatHm } from "@calcom/lib/flowkoBusiness/desk";
import { receiptTimes } from "@calcom/lib/flowkoBusiness/receiptTimes";
import { todayIn } from "@calcom/lib/flowkoBusiness/roster";
import { fullVisitDate, visitDate } from "@calcom/lib/flowkoBusiness/visitDate";
import logger from "@calcom/lib/logger";
import type { FormCancel } from "./cancelByForm";
import type { FlowkoDb } from "./db";
import { salonMailAddress } from "./salonMail";

const log = logger.getSubLogger({ prefix: ["flowko-cancel-form-mail"] });

async function logged(kind: string, businessId: number, send: () => Promise<string>): Promise<void> {
  try {
    const outcome = await send();
    if (outcome !== "sent") log.warn("cancel form mail not sent", { kind, businessId, outcome });
  } catch (error) {
    log.warn("cancel form mail not sent", {
      kind,
      businessId,
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}

export async function sendFormCancelNotFound(db: FlowkoDb, cancel: FormCancel): Promise<void> {
  const { businessId, timeZone, start, sent } = cancel;
  const business = await db.flowkoBusiness.findUniqueOrThrow({
    where: { id: businessId },
    select: { name: true, phone: true, email: true },
  });
  await logged("customer", businessId, () =>
    sendFlowkoCancelNotFoundEmail({
      to: cancel.email,
      salon: { name: business.name, phone: business.phone?.trim() || null, email: business.email },
      times: receiptTimes({ start, sent, timeZone }, "sl"),
    })
  );
  await logged("salon", businessId, async () => {
    const salon = await salonMailAddress(db, { id: businessId, email: business.email });
    if (!salon) return "no_recipient";
    const date = todayIn(timeZone, start);
    return sendFlowkoCancelCheckEmail({
      to: salon.address,
      ownerFallback: salon.ownerFallback,
      name: cancel.name,
      email: cancel.email,
      visit: visitDate(date, "sl"),
      date: fullVisitDate(date, "sl"),
      time: formatHm(start.getTime(), timeZone),
      dayUrl: `${WEBAPP_URL}/koledar?view=day&date=${date}`,
    });
  });
}
