// Flowko U41: the server side of /<business>, the booking page of a team. Businesses and usernames share one name
// space, so the route [user] asks here first and goes on to the page it always showed when there is none. Slovene or
// English by the visitor's browser (not the account of somebody who is signed in), Slovene when it asks for neither.
// Not listed by search engines; the frame headers of next.config.ts keep it out of other websites. Server only.
import { readOnlinePage } from "@calcom/features/flowkoBusiness/onlinePage";
import { getTranslation, loadTranslations } from "@calcom/i18n/server";
import { APP_NAME } from "@calcom/lib/constants";
import type { OnlinePage } from "@calcom/lib/flowkoBusiness/online";
import { prisma } from "@calcom/prisma";
import { parse } from "accept-language-parser";
import { CustomI18nProvider } from "app/CustomI18nProvider";
import type { Metadata } from "next";
import { headers } from "next/headers";
import OnlinePageView from "~/flowko-online/online-page-view";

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
      ([key]) => key.startsWith("flowko_online_") || key === "flowko_call_body_no_phone"
    )
  );
}

/** The booking page under this name, or null when there is none. */
export async function loadOnlinePage(name: string | string[] | undefined): Promise<OnlinePage | null> {
  return typeof name === "string" ? readOnlinePage(prisma, name.toLowerCase()) : null;
}

export async function onlinePageMetadata(page: OnlinePage): Promise<Metadata> {
  const t = await getTranslation(await onlineLocale(), "common");
  const title = t("flowko_call_title", { name: page.salon.name, interpolation: { escapeValue: false } });
  return { title: `${title} | ${APP_NAME}`, robots: { index: false, follow: false } };
}

export async function renderOnlinePage(page: OnlinePage): Promise<JSX.Element> {
  const locale = await onlineLocale();
  return (
    <CustomI18nProvider translations={await onlineTexts(locale)} locale={locale} ns={TEXTS}>
      <div lang={locale}>
        <OnlinePageView page={page} />
      </div>
    </CustomI18nProvider>
  );
}
