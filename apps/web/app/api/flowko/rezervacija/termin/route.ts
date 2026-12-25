// Flowko U41: „Rezerviraj termin“. The answer goes out as soon as the visit is saved; the confirmation and the worker's
// Google calendar follow in `after`, which Next also waits for when the server is stopped for a new version.
import { FlowkoBusinessError } from "@calcom/features/flowkoBusiness/errors";
import { afterOnlineVisit, saveOnlineVisit } from "@calcom/features/flowkoBusiness/onlineBooking";
import { onlineSaveSchema } from "@calcom/lib/flowkoBusiness/onlineRequests";
import prisma from "@calcom/prisma";
import { publicAnswer, publicPost } from "@lib/flowko/publicRequest";
import { after } from "next/server";

export const POST = publicPost({ name: "Save", perMinute: 10, schema: onlineSaveSchema }, async (input) => {
  try {
    const { answer, bookingId } = await saveOnlineVisit(prisma, input, new Date());
    if (bookingId !== null) after(() => afterOnlineVisit(prisma, bookingId));
    return publicAnswer(answer);
  } catch (error) {
    // A phone number or an e-mail address the form should have named.
    if (error instanceof FlowkoBusinessError && error.code === "bad_customer") {
      return publicAnswer({ code: "bad_request" }, 400);
    }
    throw error;
  }
});
