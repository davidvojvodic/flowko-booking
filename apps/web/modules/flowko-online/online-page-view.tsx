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
import { OnlineSteps } from "./OnlineSteps";
import { PhoneLink } from "./PhoneLink";
import { COLUMN, SalonHeader } from "./SalonHeader";
import { ServicesStep } from "./ServicesStep";
import { CARD, HEADING, onlineTheme, PAGE } from "./theme";
import { VisitBar } from "./VisitBar";

function ByPhone({ salon }: { salon: OnlineSalon }) {
  const { t } = useLocale();
  return (
    <div className={`${CARD} flex flex-col items-start gap-4`}>
      <h2 className={HEADING}>{t("flowko_online_off_title")}</h2>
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
    </div>
  );
}

function BookingSteps({ page }: { page: Extract<OnlinePage, { on: true }> }) {
  const [chosenIds, setChosenIds] = useState<number[]>([]);
  return (
    <>
      <OnlineSteps current="services" />
      <div className={`${CARD} flex flex-1 flex-col justify-between sm:flex-none`}>
        <ServicesStep
          services={page.services}
          closedServices={page.closedServices}
          phone={page.salon.phone}
          chosenIds={chosenIds}
          onChange={setChosenIds}
        />
        <VisitBar visit={visitOf(page.services, chosenIds)} />
      </div>
    </>
  );
}

export default function OnlinePageView({ page }: { page: OnlinePage }) {
  const canBook = page.on && page.services.length > 0;
  return (
    <div style={onlineTheme} className={PAGE} data-testid="flowko-online-page">
      <SalonHeader name={page.salon.name} address={page.salon.address}>
        {canBook && page.salon.phone !== null && <PhoneLink phone={page.salon.phone} />}
      </SalonHeader>
      <main className={`${COLUMN} flex flex-1 flex-col pt-4 sm:py-8`}>
        {canBook ? <BookingSteps page={page} /> : <ByPhone salon={page.salon} />}
      </main>
    </div>
  );
}
