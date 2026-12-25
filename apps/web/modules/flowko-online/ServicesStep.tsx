// Flowko U41: choosing the services of one visit, up to ONLINE_SERVICES_MAX. A service that nobody does together with
// the choice stays in its place, grey, and says that it needs its own visit; it takes focus so that everybody can
// read why. Services that are not online follow by name with the phone number.
"use client";

import {
  durationText,
  groupServices,
  needsOwnVisit,
  type OnlineService,
  priceText,
} from "@calcom/lib/flowkoBusiness/online";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { CheckIcon } from "@coss/ui/icons";
import { useId } from "react";
import { CancelLink } from "./CancelLink";
import { PhoneText } from "./PhoneText";
import { FOCUS, HEADING, LIST } from "./theme";

function ServiceRow(props: {
  service: OnlineService;
  chosen: boolean;
  ownVisit: boolean;
  onTap: () => void;
}) {
  const { t } = useLocale();
  const { service, chosen, ownVisit } = props;
  const duration = durationText(service.minutes);
  return (
    <button
      type="button"
      aria-pressed={chosen}
      aria-disabled={ownVisit || undefined}
      onClick={ownVisit ? undefined : props.onTap}
      className={classNames(
        // scroll margins: a row that takes focus is never under the header or the bar
        "grid min-h-[60px] w-full scroll-mt-24 scroll-mb-28 grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-2 text-left transition-colors duration-150 motion-reduce:transition-none",
        ownVisit && "bg-cal-muted text-subtle cursor-default",
        !ownVisit && (chosen ? "bg-subtle" : "bg-default hover:bg-cal-muted"),
        FOCUS,
        "focus-visible:-outline-offset-2"
      )}>
      <span
        aria-hidden
        className={classNames(
          "grid size-[22px] place-items-center rounded-md border-[1.5px] transition-colors duration-150 motion-reduce:transition-none",
          chosen
            ? "bg-brand-default border-brand-default text-brand"
            : "bg-default border-[color:var(--cal-text-muted)] text-transparent",
          ownVisit && "border-subtle bg-subtle"
        )}>
        <CheckIcon className="size-4" />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span
          data-name
          className={classNames("block font-medium", !ownVisit && "text-emphasis font-semibold")}>
          {service.name}
        </span>{" "}
        <span className="text-subtle block text-sm">
          {ownVisit ? t("flowko_online_own_visit", { duration, ...RAW }) : duration}
        </span>{" "}
      </span>
      {!ownVisit && service.priceCents !== null && (
        <span className="text-emphasis tabular-nums">{priceText(service.priceCents)}</span>
      )}
    </button>
  );
}

function ClosedService({ name, phone }: { name: string; phone: string }) {
  const { t } = useLocale();
  return (
    <li className="text-subtle [overflow-wrap:anywhere]">
      <PhoneText
        phone={phone}
        sentence={(number) => t("flowko_online_by_phone", { service: name, phone: number, ...RAW })}
      />
    </li>
  );
}

export function ServicesStep(props: {
  services: OnlineService[];
  closedServices: string[];
  phone: string | null;
  slug: string;
  chosenIds: number[];
  onToggle: (serviceId: number) => void;
}) {
  const { t } = useLocale();
  const { services, closedServices, phone, chosenIds } = props;
  const id = useId();

  return (
    <div className="flex flex-col gap-5">
      <h2 tabIndex={-1} className={HEADING}>
        {t("flowko_online_choose_services")}
      </h2>
      {groupServices(services).map((group) => {
        const headingId = `${id}-${group.services[0].id}`;
        return (
          <div key={headingId}>
            {group.category !== null && (
              <h3
                id={headingId}
                className="text-emphasis mb-2 text-base font-semibold [overflow-wrap:anywhere]">
                {group.category}
              </h3>
            )}
            <ul aria-labelledby={group.category !== null ? headingId : undefined} className={LIST}>
              {group.services.map((service) => (
                <li key={service.id}>
                  <ServiceRow
                    service={service}
                    chosen={chosenIds.includes(service.id)}
                    ownVisit={needsOwnVisit(services, chosenIds, service.id)}
                    onTap={() => props.onToggle(service.id)}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {phone !== null && closedServices.length > 0 && (
        <ul className="text-sm">
          {closedServices.map((name) => (
            <ClosedService key={name} name={name} phone={phone} />
          ))}
        </ul>
      )}
      <CancelLink slug={props.slug} />
    </div>
  );
}
