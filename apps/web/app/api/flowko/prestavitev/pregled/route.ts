// Flowko U42: after „Prestavi termin“: the days with a free time for the visit behind the link.
import { answerMoveOverview } from "@calcom/features/flowkoBusiness/moveAnswers";
import { moveOverviewSchema } from "@calcom/lib/flowkoBusiness/moveRequests";
import prisma from "@calcom/prisma";
import { publicAnswer, publicPost } from "@lib/flowko/publicRequest";
import { readSessionUserId } from "@lib/flowko/sessionUserId";

// „Times“ is one counter for all reads of free times, also those of the booking page.
export const POST = publicPost({ name: "Times", perMinute: 60, schema: moveOverviewSchema }, async (input) =>
  publicAnswer(
    await answerMoveOverview(prisma, { ...input, sessionUserId: await readSessionUserId() }, new Date())
  )
);
