// Flowko U41: the overview after the services are chosen: each worker's first free time and free days.
import { answerOnlineOverview } from "@calcom/features/flowkoBusiness/onlineAnswers";
import { onlineOverviewSchema } from "@calcom/lib/flowkoBusiness/onlineRequests";
import prisma from "@calcom/prisma";
import { publicAnswer, publicPost } from "@lib/flowko/publicRequest";

// „Times“ is one counter for both reads: this one and the starts of a day.
export const POST = publicPost(
  { name: "Times", perMinute: 60, schema: onlineOverviewSchema },
  async (input) => publicAnswer(await answerOnlineOverview(prisma, input, new Date()))
);
