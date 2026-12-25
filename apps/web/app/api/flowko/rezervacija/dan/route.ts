// Flowko U41: the free starts of the day a customer has tapped, for one worker or for „Kdorkoli“.
import { answerOnlineDay } from "@calcom/features/flowkoBusiness/onlineAnswers";
import { onlineDaySchema } from "@calcom/lib/flowkoBusiness/onlineRequests";
import prisma from "@calcom/prisma";
import { publicAnswer, publicPost } from "@lib/flowko/publicRequest";

// „Times“ is one counter for both reads: this one and the overview.
export const POST = publicPost({ name: "Times", perMinute: 60, schema: onlineDaySchema }, async (input) =>
  publicAnswer(await answerOnlineDay(prisma, input, new Date()))
);
