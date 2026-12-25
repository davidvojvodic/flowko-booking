// Flowko U41: the server side of the two pages about cancelling. Their routes ask here first and go on to the page they
// always showed when there is no answer. /booking/<uid>, the link in a customer's mail, is „Vaš termin“, except for a
// booking that is not on a business's calendar, an unknown link and a signed-in member of that business.
// /<business>/odpoved is cancelling without the e-mail, as long as /<business> is a booking page. Server only.
import { readCancelForm, readVisitPage } from "@calcom/features/flowkoBusiness/visitPage";
import type { CancelFormPage, VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { prisma } from "@calcom/prisma";
import type { Metadata } from "next";
import CancelFormView from "~/flowko-cancel/cancel-form-view";
import VisitView from "~/flowko-cancel/visit-view";
import { customerPageMetadata, inVisitorsLanguage } from "./onlinePage";
import { readSessionUserId } from "./sessionUserId";

type Param = string | string[] | undefined;

export async function loadVisitPage(uid: Param): Promise<VisitPage | null> {
  if (typeof uid !== "string") return null;
  return readVisitPage(prisma, { uid, sessionUserId: await readSessionUserId() }, new Date());
}

export const visitPageMetadata = (visit: VisitPage): Promise<Metadata> =>
  customerPageMetadata((t) => `${t("flowko_online_visit")}: ${visit.salon.name}`);

export const renderVisitPage = (visit: VisitPage, uid: Param): Promise<JSX.Element> =>
  inVisitorsLanguage(<VisitView visit={visit} uid={String(uid)} />);

type CancelForm = { page: CancelFormPage; slug: string };

export async function loadCancelForm(params: { user?: Param; type?: Param }): Promise<CancelForm | null> {
  if (params.type !== "odpoved" || typeof params.user !== "string") return null;
  const slug = params.user.toLowerCase();
  const page = await readCancelForm(prisma, slug);
  return page && { page, slug };
}

export const cancelFormMetadata = ({ page }: CancelForm): Promise<Metadata> =>
  customerPageMetadata((t) => `${t("flowko_online_cancel_title")}: ${page.salon.name}`);

export const renderCancelForm = ({ page, slug }: CancelForm): Promise<JSX.Element> =>
  inVisitorsLanguage(<CancelFormView page={page} slug={slug} />);
