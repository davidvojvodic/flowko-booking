// Flowko U41: the server side of the page behind the link in a customer's mail (/booking/<uid>, „Vaš termin“). The route
// asks here first and goes on to the page it always showed when there is no answer: a booking that is not on a
// business's calendar, an unknown link, or a signed-in member of that business. Server only.
import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { readVisitPage } from "@calcom/features/flowkoBusiness/visitPage";
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { prisma } from "@calcom/prisma";
import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import VisitView from "~/flowko-cancel/visit-view";
import { customerPageMetadata, inVisitorsLanguage } from "./onlinePage";

type Uid = string | string[] | undefined;

export async function loadVisitPage(uid: Uid): Promise<VisitPage | null> {
  if (typeof uid !== "string") return null;
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
  return readVisitPage(prisma, { uid, sessionUserId: session?.user?.id ?? null }, new Date());
}

export const visitPageMetadata = (visit: VisitPage): Promise<Metadata> =>
  customerPageMetadata((t) => `${t("flowko_online_visit")}: ${visit.salon.name}`);

export const renderVisitPage = (visit: VisitPage, uid: Uid): Promise<JSX.Element> =>
  inVisitorsLanguage(<VisitView visit={visit} uid={String(uid)} />);
