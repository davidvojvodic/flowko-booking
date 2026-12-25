import { WEBAPP_URL } from "@calcom/lib/constants";
import { getBrowserLocale } from "@calcom/features/auth/lib/getLocale";
import { loadTranslations } from "@calcom/i18n/server";
import { getEventTypePageLocale } from "@lib/booking/getBookerPageLocale";
import { buildLegacyCtx, decodeParams } from "@lib/buildLegacyCtx";
import { cancelFormMetadata, loadCancelForm, renderCancelForm } from "@lib/flowko/cancelPages"; // Flowko U41
import {
  customerViewport,
  loadPrivacyNotice,
  privacyNoticeMetadata,
  renderPrivacyNotice,
} from "@lib/flowko/onlinePage"; // Flowko U41
import { getServerSideProps } from "@server/lib/[user]/[type]/getServerSideProps";
import type { PageProps } from "app/_types";
import { generateMeetingMetadata } from "app/_utils";
import { CustomI18nProvider } from "app/CustomI18nProvider";
import { withAppDirSsr } from "app/WithAppDirSsr";
import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type React from "react";
import type { PageProps as LegacyPageProps } from "~/users/views/users-type-public-view";
import LegacyPage from "~/users/views/users-type-public-view";

const getData: (ctx: ReturnType<typeof buildLegacyCtx>) => Promise<LegacyPageProps> =
  withAppDirSsr<LegacyPageProps>(getServerSideProps);

const ServerPage = async ({ params, searchParams }: PageProps): Promise<JSX.Element> => {
  // Flowko U41: /<business>/odpoved is cancelling without the e-mail
  const cancelForm = await loadCancelForm(await params);
  if (cancelForm) return renderCancelForm(cancelForm);
  // Flowko U41: /<business>/zasebnost is the privacy notice of a business that keeps its text here
  const notice = await loadPrivacyNotice(await params);
  if (notice) return renderPrivacyNotice(notice);

  const legacyCtx = buildLegacyCtx(await headers(), await cookies(), await params, await searchParams);
  const props = await getData(legacyCtx);

  // Flowko U13-25: the event type's interface language; only with it off (null), the owner's instead of the visitor's browser
  const locale = await getEventTypePageLocale({
    interfaceLanguage: props.eventData?.interfaceLanguage,
    eventTypeId: props.eventData?.id,
    browserLocale: getBrowserLocale(legacyCtx.req),
  });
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
  customerViewport((await loadCancelForm(await params)) ?? (await loadPrivacyNotice(await params)));

export const generateMetadata = async ({ params, searchParams }: PageProps): Promise<Metadata> => {
  const cancelForm = await loadCancelForm(await params); // Flowko U41
  if (cancelForm) return cancelFormMetadata(cancelForm);
  const notice = await loadPrivacyNotice(await params); // Flowko U41
  if (notice) return privacyNoticeMetadata(notice);

  const legacyCtx = buildLegacyCtx(await headers(), await cookies(), await params, await searchParams);
  const props = await getData(legacyCtx);

  const { booking, isSEOIndexable = true, eventData, isBrandingHidden } = props;
  const rescheduleUid = booking?.uid;
  const profileName = eventData?.profile?.name ?? "";
  const title = eventData?.title ?? "";
  const meeting = {
    title,
    profile: { name: profileName, image: eventData?.profile.image },
    users:
      eventData?.subsetOfUsers.map((user) => ({
        name: `${user.name}`,
        username: `${user.username}`,
      })) || [],
  };
  const decodedParams = decodeParams(await params);
  const metadata = await generateMeetingMetadata(
    meeting,
    (t) => `${rescheduleUid && !!booking ? t("reschedule") : ""} ${title} | ${profileName}`,
    (t) => `${rescheduleUid ? t("reschedule") : ""} ${title}`,
    isBrandingHidden,
    WEBAPP_URL,
    `/${decodedParams.user}/${decodedParams.type}`
  );

  return {
    ...metadata,
    robots: {
      follow: !(eventData?.hidden || !isSEOIndexable),
      index: !(eventData?.hidden || !isSEOIndexable),
    },
  };
};

export default ServerPage;
