import { loadTranslations } from "@calcom/i18n/server";
import { WEBAPP_URL } from "@calcom/lib/constants";
import { getUserPageLocale } from "@lib/booking/getBookerPageLocale";
import { buildLegacyCtx, decodeParams } from "@lib/buildLegacyCtx";
import {
  customerViewport,
  loadOnlinePage,
  onlinePageMetadata,
  renderOnlinePage,
} from "@lib/flowko/onlinePage"; // Flowko U41
import { getServerSideProps } from "@server/lib/[user]/getServerSideProps";
import type { PageProps } from "app/_types";
import { generateMeetingMetadata } from "app/_utils";
import { CustomI18nProvider } from "app/CustomI18nProvider";
import { withAppDirSsr } from "app/WithAppDirSsr";
import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type React from "react";
import type { PageProps as LegacyPageProps } from "~/users/views/users-public-view";
import LegacyPage from "~/users/views/users-public-view";

const getData: (ctx: ReturnType<typeof buildLegacyCtx>) => Promise<LegacyPageProps> =
  withAppDirSsr<LegacyPageProps>(getServerSideProps);

const ServerPage = async ({ params, searchParams }: PageProps): Promise<JSX.Element> => {
  // Flowko U41: /<business> is the booking page of a team
  const onlinePage = await loadOnlinePage((await params).user);
  if (onlinePage) return renderOnlinePage(onlinePage);

  const props = await getData(
    buildLegacyCtx(await headers(), await cookies(), await params, await searchParams)
  );

  // Flowko U13-25: in the user's own language, not the visitor's browser language, like their event types
  const locale = await getUserPageLocale(props.profile?.username);
  if (locale) {
    const ns = "common";
    const translations = await loadTranslations(locale, ns);
    return (
      <CustomI18nProvider translations={translations} locale={locale} ns={ns}>
        <LegacyPage {...props} />
      </CustomI18nProvider>
    );
  }

  return <LegacyPage {...props} />;
};

// Flowko U41
export const generateViewport = async ({ params }: PageProps): Promise<Viewport> =>
  customerViewport(await loadOnlinePage((await params).user));

export const generateMetadata = async ({ params, searchParams }: PageProps): Promise<Metadata> => {
  const onlinePage = await loadOnlinePage((await params).user); // Flowko U41
  if (onlinePage) return onlinePageMetadata(onlinePage);

  const props = await getData(
    buildLegacyCtx(await headers(), await cookies(), await params, await searchParams)
  );

  const { profile, markdownStrippedBio, isOrgSEOIndexable } = props;
  const isOrg = !!profile?.organization;
  const allowSEOIndexing =
    (!isOrg && profile.allowSEOIndexing) || (isOrg && isOrgSEOIndexable && profile.allowSEOIndexing);

  const meeting = {
    title: markdownStrippedBio,
    profile: { name: `${profile.name}`, image: profile.image },
    users: [{ username: `${profile.username}`, name: `${profile.name}` }],
  };
  const metadata = await generateMeetingMetadata(
    meeting,
    () => profile.name,
    () => markdownStrippedBio,
    false,
    WEBAPP_URL,
    `/${decodeParams(await params).user}`
  );

  return {
    ...metadata,
    robots: {
      follow: allowSEOIndexing,
      index: allowSEOIndexing,
    },
  };
};

export default ServerPage;
