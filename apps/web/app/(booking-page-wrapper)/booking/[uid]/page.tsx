import { getBrowserLocale } from "@calcom/features/auth/lib/getLocale";
import { loadTranslations } from "@calcom/i18n/server";
import { BookingStatus } from "@calcom/prisma/enums";
import { getEventTypePageLocale } from "@lib/booking/getBookerPageLocale";
import { buildLegacyCtx } from "@lib/buildLegacyCtx";
import { loadVisitPage, renderVisitPage, visitPageMetadata } from "@lib/flowko/cancelPages"; // Flowko U41
import { customerViewport } from "@lib/flowko/onlinePage"; // Flowko U41
import type { PageProps as _PageProps } from "app/_types";
import { _generateMetadata } from "app/_utils";
import { CustomI18nProvider } from "app/CustomI18nProvider";
import { withAppDirSsr } from "app/WithAppDirSsr";
import type { Viewport } from "next";
import { cookies, headers } from "next/headers";
import OldPage from "~/bookings/views/bookings-single-view";
import {
  type PageProps as ClientPageProps,
  getServerSideProps,
} from "~/bookings/views/bookings-single-view.getServerSideProps";

const getData = withAppDirSsr<ClientPageProps>(getServerSideProps);

// Flowko U41
export const generateViewport = async ({ params }: _PageProps): Promise<Viewport> =>
  customerViewport(await loadVisitPage((await params).uid));

export const generateMetadata = async ({ params, searchParams }: _PageProps) => {
  const visit = await loadVisitPage((await params).uid); // Flowko U41
  if (visit) return visitPageMetadata(visit);

  const { bookingInfo, eventType, recurringBookings, orgSlug } = await getData(
    buildLegacyCtx(await headers(), await cookies(), await params, await searchParams)
  );
  const needsConfirmation = bookingInfo.status === BookingStatus.PENDING && eventType.requiresConfirmation;

  const metadata = await _generateMetadata(
    (t) =>
      t(`booking_${needsConfirmation ? "submitted" : "confirmed"}${recurringBookings ? "_recurring" : ""}`),
    (t) =>
      t(`booking_${needsConfirmation ? "submitted" : "confirmed"}${recurringBookings ? "_recurring" : ""}`),
    false,
    process.env.NEXT_PUBLIC_WEBAPP_URL ?? "",
    `/booking/${(await params).uid}`
  );

  return {
    ...metadata,
    robots: {
      index: false,
      follow: false,
    },
  };
};

const ServerPage = async ({ params, searchParams }: _PageProps) => {
  // Flowko U41: a customer's visit on a business's calendar is „Vaš termin“
  const { uid } = await params;
  const visit = await loadVisitPage(uid);
  if (visit) return renderVisitPage(visit, uid);

  const context = buildLegacyCtx(await headers(), await cookies(), await params, await searchParams);
  const props = await getData(context);

  // Flowko U13-25: the event type's interface language; only with it off (null), the owner's instead of the visitor's browser
  const eventLocale = await getEventTypePageLocale({
    interfaceLanguage: props.eventType?.interfaceLanguage,
    eventTypeId: props.eventType?.id,
    browserLocale: getBrowserLocale(context.req),
  });
  if (eventLocale) {
    const ns = "common";
    const translations = await loadTranslations(eventLocale, ns);
    return (
      <CustomI18nProvider translations={translations} locale={eventLocale} ns={ns}>
        <OldPage {...props} />
      </CustomI18nProvider>
    );
  }

  return <OldPage {...props} />;
};
export default ServerPage;
