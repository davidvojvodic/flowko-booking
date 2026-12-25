// Flowko U41: the server side of /<business>, the booking page of a team, and of /<business>/zasebnost, its privacy notice. Businesses and usernames share one name
// space, so the route [user] asks here first and goes on to the page it always showed when there is none. Slovene or
// English by the visitor's browser (not the account of somebody who is signed in), Slovene when it asks for neither.
// Not listed by search engines; the frame headers of next.config.ts keep it out of other websites. Server only.
import { readOnlinePage, readPrivacyNotice } from "@calcom/features/flowkoBusiness/onlinePage";
import { getTranslation, loadTranslations } from "@calcom/i18n/server";
import { APP_NAME } from "@calcom/lib/constants";
import type { OnlinePage, OnlinePrivacyNotice } from "@calcom/lib/flowkoBusiness/online";
import { prisma } from "@calcom/prisma";
import { parse } from "accept-language-parser";
import { CustomI18nProvider } from "app/CustomI18nProvider";
import type { TFunction } from "i18next";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import OnlinePageView from "~/flowko-online/online-page-view";
import PrivacyNoticeView from "~/flowko-online/privacy-notice-view";

type OnlineLocale = "sl" | "en";

const isOnlineLocale = (code: string): code is OnlineLocale => code === "sl" || code === "en";

/** The first of the two languages in the order the browser prefers them. */
async function onlineLocale(): Promise<OnlineLocale> {
  const wanted = parse((await headers()).get("accept-language") ?? "").map(({ code }) => code.toLowerCase());
  return wanted.find(isOnlineLocale) ?? "sl";
}

/** Only the texts of this page, under their own name, so they never stand in for the app's in the shared cache. */
const TEXTS = "flowko-online";
async function onlineTexts(locale: OnlineLocale): Promise<Record<string, string>> {
  const all = await loadTranslations(locale, "common");
  return Object.fromEntries(
    Object.entries(all).filter(
      ([key]) => /^flowko_(online|mail_online)_/.test(key) || key === "flowko_call_body_no_phone"
    )
  );
}

/** The booking page under this name with its address, or null when there is none. */
export async function loadOnlinePage(
  name: string | string[] | undefined
): Promise<{ page: OnlinePage; slug: string } | null> {
  if (typeof name !== "string") return null;
  const slug = name.toLowerCase();
  const page = await readOnlinePage(prisma, slug);
  return page && { page, slug };
}

/** The salon's own text at /<business>/zasebnost, or null for every other address. */
export async function loadPrivacyNotice(params: {
  user?: string | string[];
  type?: string | string[];
}): Promise<OnlinePrivacyNotice | null> {
  if (params.type !== "zasebnost" || typeof params.user !== "string") return null;
  return readPrivacyNotice(prisma, params.user.toLowerCase());
}

/** The title of a page for customers, in the visitor's language; no search engine lists it. */
export async function customerPageMetadata(title: (t: TFunction) => string): Promise<Metadata> {
  const t = await getTranslation(await onlineLocale(), "common");
  return { title: `${title(t)} | ${APP_NAME}`, robots: { index: false, follow: false } };
}

/** Customers may enlarge their pages with two fingers; the layout forbids it for every page of the app. */
export const customerViewport = (customerPage: object | null): Viewport =>
  customerPage ? { maximumScale: 5, userScalable: true } : {};

export const onlinePageMetadata = ({ page }: { page: OnlinePage }): Promise<Metadata> =>
  customerPageMetadata((t) =>
    t("flowko_call_title", { name: page.salon.name, interpolation: { escapeValue: false } })
  );

export const privacyNoticeMetadata = (notice: OnlinePrivacyNotice): Promise<Metadata> =>
  customerPageMetadata((t) => `${t("flowko_online_privacy")}: ${notice.name}`);

export async function inVisitorsLanguage(view: JSX.Element): Promise<JSX.Element> {
  const locale = await onlineLocale();
  return (
    <CustomI18nProvider translations={await onlineTexts(locale)} locale={locale} ns={TEXTS}>
      <div lang={locale}>{view}</div>
    </CustomI18nProvider>
  );
}

export const renderOnlinePage = (props: { page: OnlinePage; slug: string }): Promise<JSX.Element> =>
  inVisitorsLanguage(<OnlinePageView page={props.page} slug={props.slug} />);

export const renderPrivacyNotice = (notice: OnlinePrivacyNotice): Promise<JSX.Element> =>
  inVisitorsLanguage(<PrivacyNoticeView notice={notice} />);
