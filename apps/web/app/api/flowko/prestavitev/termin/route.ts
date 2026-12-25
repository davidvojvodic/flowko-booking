// Flowko U42: „Potrdi prestavitev“. The answer goes out as soon as the visit stands at its new time; the mails and the
// worker's Google calendar follow in `after`, which Next also waits for when the server is stopped for a new version.
import { afterCustomerMove, saveCustomerMove } from "@calcom/features/flowkoBusiness/moveByCustomer";
import { moveSaveSchema } from "@calcom/lib/flowkoBusiness/moveRequests";
import prisma from "@calcom/prisma";
import { publicAnswer, publicPost } from "@lib/flowko/publicRequest";
import { readSessionUserId } from "@lib/flowko/sessionUserId";
import { after } from "next/server";

// „Save“ is one counter for whatever a customer saves, also on the booking page.
export const POST = publicPost({ name: "Save", perMinute: 10, schema: moveSaveSchema }, async (input) => {
  const asked = { ...input, sessionUserId: await readSessionUserId() };
  const { answer, moved } = await saveCustomerMove(prisma, asked, new Date());
  if (moved !== null) after(() => afterCustomerMove(prisma, moved));
  return publicAnswer(answer);
});
