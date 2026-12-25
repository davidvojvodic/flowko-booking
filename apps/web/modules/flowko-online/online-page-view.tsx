// Flowko U41: /<business>, the booking page of a team, phone first, one centred column on a computer. The server
// gives it the whole answer (OnlinePage), so nothing is asked again for the first step. What a visitor chooses lives in
// memory only (BookingSteps.tsx): not in the address, not on the device. Switched off, or without a service to choose, it shows
// the salon's phone number. It loads nothing of the calendar (online-page-view.test.tsx).
"use client";

import type { OnlinePage, OnlineSalon } from "@calcom/lib/flowkoBusiness/online";
import { dropDoubledFullStop } from "@calcom/lib/flowkoBusiness/sentence";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { useState } from "react";
import { BookingSteps } from "./BookingSteps";
import { CancelLink } from "./CancelLink";
import { PhoneLink } from "./PhoneLink";
import { COLUMN, SalonHeader } from "./SalonHeader";
import { CARD, HEADING, onlineTheme, PAGE } from "./theme";

function ByPhone({ salon, slug }: { salon: OnlineSalon; slug: string }) {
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
      <CancelLink slug={slug} />
    </div>
  );
}

export default function OnlinePageView({ page, slug }: { page: OnlinePage; slug: string }) {
  const [switchedOff, setSwitchedOff] = useState(false);
  const canBook = page.on && page.services.length > 0 && !switchedOff;
  return (
    <div style={onlineTheme} className={PAGE} data-testid="flowko-online-page">
      <SalonHeader name={page.salon.name} address={page.salon.address}>
        {canBook && page.salon.phone !== null && <PhoneLink phone={page.salon.phone} />}
      </SalonHeader>
      <main className={`${COLUMN} flex flex-1 flex-col pt-4 sm:py-8`}>
        {canBook ? (
          <BookingSteps page={page} slug={slug} onOff={() => setSwitchedOff(true)} />
        ) : (
          <ByPhone salon={page.salon} slug={slug} />
        )}
      </main>
    </div>
  );
}
