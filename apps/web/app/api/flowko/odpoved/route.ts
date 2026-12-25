// Flowko U41: cancelling without the e-mail (/<business>/odpoved). The answer is the same whether there is a visit or not
// and goes out before anybody looks for one: that and the mails follow in `after`, which Next also waits for when the
// server is stopped for a new version. Above the limits the page shows the phone number.
import { finishFormCancel, receiveFormCancel } from "@calcom/features/flowkoBusiness/cancelByForm";
import { checkRateLimitAndThrowError } from "@calcom/lib/checkRateLimitAndThrowError";
import { cancelFormSchema } from "@calcom/lib/flowkoBusiness/cancelForm";
import getIP from "@calcom/lib/getIP";
import logger from "@calcom/lib/logger";
import { piiHasher } from "@calcom/lib/server/PiiHasher";
import prisma from "@calcom/prisma";
import { publicAnswer, publicPost } from "@lib/flowko/publicRequest";
import { after } from "next/server";

const log = logger.getSubLogger({ prefix: ["flowko-cancel-form"] });

/** Throws the 429 the frame answers with. */
const count = (
  what: "Connection" | "Email" | "Business",
  key: string,
  limit: number,
  duration: "1h" | "1d"
) =>
  checkRateLimitAndThrowError({
    rateLimitingType: "core",
    identifier: `flowkoOnlineCancel${what}:${key}`,
    opts: { limit: { limit, duration } },
  });

export const POST = publicPost(
  { name: "Cancel", perMinute: 10, schema: cancelFormSchema },
  async (input, req) => {
    await count("Connection", piiHasher.hash(getIP(req)), 5, "1h");
    const received = await receiveFormCancel(prisma, input, new Date());
    if (received.code !== "received") return publicAnswer({ code: received.code });
    const { cancel } = received;
    await count("Email", piiHasher.hash(input.email.toLowerCase()), 5, "1h");
    await count("Business", String(cancel.businessId), 30, "1d");
    after(async () => {
      try {
        await finishFormCancel(prisma, cancel);
      } catch (error) {
        log.error("cancel form not finished", {
          businessId: cancel.businessId,
          error: error instanceof Error ? error.name : "unknown",
        });
      }
    });
    return publicAnswer({ code: "received" });
  }
);
