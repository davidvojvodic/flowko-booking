// Flowko U41: /<business>/zasebnost, the text of the salon's privacy notice. It is shown as the letters it consists of:
// React text in paragraphs, no markup, no links.
"use client";

import type { OnlinePrivacyNotice } from "@calcom/lib/flowkoBusiness/online";
import { privacyParagraphs } from "@calcom/lib/flowkoBusiness/privacyNotice";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { COLUMN, SalonHeader } from "./SalonHeader";
import { CARD, HEADING, onlineTheme, PAGE } from "./theme";

export default function PrivacyNoticeView({ notice }: { notice: OnlinePrivacyNotice }) {
  const { t } = useLocale();
  return (
    <div style={onlineTheme} className={PAGE}>
      <SalonHeader name={notice.name} address={notice.address} />
      <main className={`${COLUMN} py-4 sm:py-8`}>
        <div className={`${CARD} flex flex-col gap-4 [overflow-wrap:anywhere]`}>
          <h2 className={HEADING}>{t("flowko_online_privacy")}</h2>
          {privacyParagraphs(notice.text).map((paragraph, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the text never changes while it is shown
            <p key={index} className="whitespace-pre-wrap">
              {paragraph}
            </p>
          ))}
        </div>
      </main>
    </div>
  );
}
