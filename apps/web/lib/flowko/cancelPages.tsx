// Flowko U41: the server side of the two pages about cancelling. Their routes ask here first and go on to the page they
// always showed when there is no answer. /booking/<uid>, the link in a customer's mail, is „Vaš termin“, except for a
// booking that is not on a business's calendar, an unknown link and a signed-in member of that business.
// /<business>/odpoved is cancelling without the e-mail, as long as /<business> is a booking page. Server only.
import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { readVisitPage } from "@calcom/features/flowkoBusiness/visitPage";
import type { OnlineSalon } from "@calcom/lib/flowkoBusiness/online";
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { prisma } from "@calcom/prisma";
import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import CancelFormView from "~/flowko-cancel/cancel-form-view";
import VisitView from "~/flowko-cancel/visit-view";
import { customerPageMetadata, inVisitorsLanguage, loadOnlinePage } from "./onlinePage";

type Param = string | string[] | undefined;

export async function loadVisitPage(uid: Param): Promise<VisitPage | null> {
  if (typeof uid !== "string") return null;
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
  return readVisitPage(prisma, { uid, sessionUserId: session?.user?.id ?? null }, new Date());
}

export const visitPageMetadata = (visit: VisitPage): Promise<Metadata> =>
  customerPageMetadata((t) => `${t("flowko_online_visit")}: ${visit.salon.name}`);

export const renderVisitPage = (visit: VisitPage, uid: Param): Promise<JSX.Element> =>
  inVisitorsLanguage(<VisitView visit={visit} uid={String(uid)} />);

type CancelForm = { salon: OnlineSalon; slug: string };

export async function loadCancelForm(params: { user?: Param; type?: Param }): Promise<CancelForm | null> {
  if (params.type !== "odpoved") return null;
  const online = await loadOnlinePage(params.user);
  return online && { salon: online.page.salon, slug: online.slug };
}

export const cancelFormMetadata = ({ salon }: CancelForm): Promise<Metadata> =>
  customerPageMetadata((t) => `${t("flowko_online_cancel_title")}: ${salon.name}`);

export const renderCancelForm = ({ salon, slug }: CancelForm): Promise<JSX.Element> =>
  inVisitorsLanguage(<CancelFormView salon={salon} slug={slug} />);
