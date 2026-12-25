// Flowko U41: /<business>, the booking page of a team, phone first, one centred column on a computer. The server
// gives it the whole answer (OnlinePage), so nothing is asked again for the first step. What a visitor chooses lives in
// this component only: not in the address, not on the device. Switched off, or without a service to choose, it shows
// the salon's phone number. It loads nothing of the calendar (online-page-view.test.tsx).
"use client";

import { type OnlinePage, type OnlineSalon, visitOf } from "@calcom/lib/flowkoBusiness/online";
import { dropDoubledFullStop } from "@calcom/lib/flowkoBusiness/sentence";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { useState } from "react";
import { CancelLink } from "./CancelLink";
import { OnlineSteps } from "./OnlineSteps";
import { PhoneLink } from "./PhoneLink";
import { ServicesStep } from "./ServicesStep";
import { onlineTheme } from "./theme";
import { VisitBar } from "./VisitBar";

const COLUMN = "mx-auto w-full max-w-[736px] px-4 sm:px-6";
const CARD = "sm:bg-default sm:border-subtle sm:rounded-xl sm:border sm:p-7";

/** The salon's name and address; on a phone it stays in view, with the number that can always be called. */
function SalonHeader({ salon, withPhone }: { salon: OnlineSalon; withPhone: boolean }) {
  return (
    <header className="bg-default border-subtle sticky top-0 z-10 border-b sm:static">
      <div className={`${COLUMN} flex items-center justify-between gap-3 py-3 sm:py-4`}>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <h1 className="text-emphasis text-lg font-semibold leading-6">{salon.name}</h1>
          {salon.address !== null && (
            <p className="text-subtle text-[13px] leading-[18px]">{salon.address}</p>
          )}
        </div>
        {withPhone && salon.phone !== null && <PhoneLink phone={salon.phone} />}
      </div>
    </header>
  );
}

function ByPhone({ salon, slug }: { salon: OnlineSalon; slug: string }) {
  const { t } = useLocale();
  return (
    <div className={`${CARD} flex flex-col items-start gap-4`}>
      <h2 className="text-emphasis text-[22px] font-semibold leading-7 tracking-[-0.01em]">
        {t("flowko_online_off_title")}
      </h2>
      {salon.phone !== null ? (
        <>
          <p>{t("flowko_online_off_body")}</p>
          <PhoneLink phone={salon.phone} main />
        </>
      ) : (
        // The sentence ends with the name and a full stop: no ".." after "s.p." or "d.o.o."
        <p className="[overflow-wrap:anywhere]">
          {dropDoubledFullStop(t("flowko_call_body_no_phone", { name: salon.name, ...RAW }), salon.name)}
        </p>
      )}
      <CancelLink slug={slug} />
    </div>
  );
}

function BookingSteps({ page, slug }: { page: Extract<OnlinePage, { on: true }>; slug: string }) {
  const [chosenIds, setChosenIds] = useState<number[]>([]);
  return (
    <>
      <OnlineSteps current="services" />
      <div className={`${CARD} flex flex-1 flex-col justify-between sm:flex-none`}>
        <ServicesStep
          services={page.services}
          closedServices={page.closedServices}
          phone={page.salon.phone}
          slug={slug}
          chosenIds={chosenIds}
          onChange={setChosenIds}
        />
        <VisitBar visit={visitOf(page.services, chosenIds)} />
      </div>
    </>
  );
}

export default function OnlinePageView({ page, slug }: { page: OnlinePage; slug: string }) {
  const canBook = page.on && page.services.length > 0;
  return (
    <div
      style={onlineTheme}
      className="bg-default text-default sm:bg-muted flex min-h-dvh flex-col text-base"
      data-testid="flowko-online-page">
      <SalonHeader salon={page.salon} withPhone={canBook} />
      <main className={`${COLUMN} flex flex-1 flex-col pt-4 sm:py-8`}>
        {canBook ? <BookingSteps page={page} slug={slug} /> : <ByPhone salon={page.salon} slug={slug} />}
      </main>
    </div>
  );
}
