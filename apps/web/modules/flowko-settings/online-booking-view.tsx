// Flowko U41: „Spletne rezervacije“, the owner's settings of the booking page (/<business>): its switch and link, the
// how late and how far ahead customers may book, the deadline for cancelling, the salon's privacy notice, the services
// that are open on it and the workers a customer can choose there. All of it is one form over
// viewer.flowko.business.onlineSettings, so everything can be prepared while the page is off and „Shrani“ saves it at
// once. What the page cannot be on without comes back as a list and is named above the form; the edits stay. Like
// the business profile, the form is keyed by updatedAt and sends it back, so it never writes over somebody's change.
"use client";

import type {
  OnlinePageNeed,
  OnlineSettingsService,
  OnlineSettingsView,
} from "@calcom/features/flowkoBusiness/onlineSettings";
import {
  durationText,
  ONLINE_HORIZON_DAYS,
  ONLINE_NOTICE_MINUTES,
  priceText,
} from "@calcom/lib/flowkoBusiness/online";
import { CANCEL_HOURS, type CancelHours } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import { Alert } from "@calcom/ui/components/alert";
import { Button } from "@calcom/ui/components/button";
import { Switch } from "@calcom/ui/components/form";
import { SkeletonText } from "@calcom/ui/components/skeleton";
import { showToast } from "@calcom/ui/components/toast";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { refreshAfterSave } from "@calcom/web/lib/flowko/refreshAfterSave";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import type { Control, FieldPathByValue, UseFormRegisterReturn } from "react-hook-form";
import { Controller, useForm } from "react-hook-form";
import { copyText } from "./copyText";
import {
  PrivacyNoticeField,
  type PrivacyNoticeValues,
  toPrivacyNotice,
  toPrivacyNoticeValues,
} from "./PrivacyNoticeField";

type FormValues = {
  on: boolean;
  services: { id: number; open: boolean }[];
  workers: { memberId: number; online: boolean }[];
  visitEmail: boolean;
  privacyNotice: PrivacyNoticeValues;
  noticeMinutes: number;
  horizonDays: number;
  selfCancelHours: CancelHours;
};

const MISSING_KEYS: Record<OnlinePageNeed, string> = {
  phone: "flowko_online_settings_missing_phone",
  service: "flowko_online_settings_missing_service",
  privacyNotice: "flowko_online_settings_missing_privacy",
};
const COPIED_MS = 1600;
const SECTION = "border-subtle flex flex-col gap-4 border-x px-4 py-8 sm:px-6";

/** The text of a failed save: the code is in `message` (flowkoTrpcError) or, for the rate limit, in `data.code`. */
function saveErrorKey(error: unknown): string {
  const { message, data } = error as { message?: unknown; data?: { code?: unknown } | null };
  if (message === "forbidden") return "flowko_settings_error_forbidden";
  if (data?.code === "TOO_MANY_REQUESTS") return "flowko_settings_error_TOO_MANY_REQUESTS";
  return "something_went_wrong";
}

/** One switch with its name; the whole row can be tapped. */
function SwitchRow(props: {
  control: Control<FormValues>;
  name: FieldPathByValue<FormValues, boolean>;
  label: string;
  detail?: string;
}) {
  return (
    <div className="[&>div]:w-full">
      <Controller
        name={props.name}
        control={props.control}
        render={({ field }) => (
          <Switch
            checked={field.value}
            onCheckedChange={field.onChange}
            labelOnLeading
            label={
              <span className="flex min-h-11 min-w-0 flex-col justify-center py-1 [overflow-wrap:anywhere]">
                {props.label}{" "}
                {props.detail && <span className="text-subtle font-normal">{props.detail}</span>}
              </span>
            }
          />
        )}
      />
    </div>
  );
}

/** One of a few values, by name. */
function LimitSelect(props: {
  registration: UseFormRegisterReturn;
  label: string;
  options: { value: number; text: string }[];
  note?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-emphasis mb-2 block text-sm font-medium">
        {props.label}
      </label>
      <select
        id={id}
        aria-describedby={props.note && `${id}-note`}
        className="border-default bg-default text-emphasis h-11 rounded-md border px-2 text-sm"
        {...props.registration}>
        {props.options.map(({ value, text }) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      {props.note && (
        <p id={`${id}-note`} className="text-subtle mt-1 text-sm">
          {props.note}
        </p>
      )}
    </div>
  );
}

/** A named list of switches. */
function SwitchList(props: { title: string; note: string; children: ReactNode }) {
  const id = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset's legend cannot stand above a bordered list
    <div role="group" aria-labelledby={id} className={`${SECTION} border-t`}>
      <div>
        <h3 id={id} className="text-emphasis text-base font-semibold">
          {props.title}
        </h3>
        <p className="text-subtle text-sm">{props.note}</p>
      </div>
      <ul className="border-subtle divide-subtle divide-y rounded-lg border">{props.children}</ul>
    </div>
  );
}

/** „booking.flowko.si/salon-lina“ and a button that copies the whole address. */
function PageLink({ slug }: { slug: string }) {
  const { t } = useLocale();
  // Read after mount, so server and client render the same text.
  const [site, setSite] = useState({ origin: "", host: "" });
  useEffect(() => setSite({ origin: window.location.origin, host: window.location.host }), []);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    if (await copyText(`${site.origin}/${slug}`)) setCopied(true);
    else showToast(t("flowko_invite_copy_failed"), "error");
  }

  return (
    <div>
      <p className="text-emphasis text-sm font-medium">{t("flowko_online_settings_link")}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a
          href={`/${slug}`}
          target="_blank"
          rel="noreferrer"
          className="text-emphasis inline-flex min-h-11 items-center break-all text-sm underline">
          {`${site.host}/${slug}`}
        </a>
        <Button type="button" color="secondary" className="h-11" onClick={() => void copy()}>
          {t("copy")}
        </Button>
        <span role="status" className="text-subtle text-sm">
          {copied ? t("flowko_online_settings_copied") : ""}
        </span>
      </div>
    </div>
  );
}

const cancelHoursOf = (hours: number): CancelHours => CANCEL_HOURS.find((choice) => choice === hours) ?? 24;

const toFormValues = (settings: OnlineSettingsView): FormValues => ({
  on: settings.on,
  services: settings.services.map(({ id, open }) => ({ id, open })),
  workers: settings.workers.map(({ memberId, online }) => ({ memberId, online })),
  visitEmail: settings.visitEmail,
  privacyNotice: toPrivacyNoticeValues(settings.privacyNotice),
  noticeMinutes: settings.noticeMinutes,
  horizonDays: settings.horizonDays,
  selfCancelHours: cancelHoursOf(settings.selfCancelHours),
});

const serviceDetail = ({ minutes, priceCents }: OnlineSettingsService) =>
  priceCents === null ? durationText(minutes) : `${durationText(minutes)} · ${priceText(priceCents)}`;

function OnlineBookingForm(props: {
  settings: OnlineSettingsView;
  /** The settings are being read again: a save now would carry an old updatedAt. */
  refreshing: boolean;
  onStale: () => Promise<void>;
  onSaved: () => void;
}) {
  const { settings } = props;
  const { t } = useLocale();
  const router = useRouter();
  const utils = trpc.useUtils();
  const mutation = trpc.viewer.flowko.business.updateOnlineSettings.useMutation();
  const form = useForm<FormValues>({ defaultValues: toFormValues(settings) });
  const { isDirty, isSubmitting } = form.formState;
  const on = form.watch("on");
  const [missing, setMissing] = useState<OnlinePageNeed[]>([]);
  const [noticeInvalid, setNoticeInvalid] = useState(false);
  // What a save answers stands above „Shrani“, often out of sight: the focus goes there.
  const missingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (missing.length > 0) missingRef.current?.focus();
  }, [missing]);
  // Saved, but not read again: the form's updatedAt is old, so „Shrani“ waits for a refresh that worked.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const readAgain = async () =>
    setRefreshFailed(
      !(await refreshAfterSave(
        () =>
          utils.viewer.flowko.business.onlineSettings.invalidate(undefined, undefined, {
            throwOnError: true,
          }),
        // the profile shows the page to call only while this one is off, and carries the same version
        [() => utils.viewer.flowko.business.settings.invalidate()]
      ))
    );

  async function retry() {
    setRetrying(true);
    await readAgain();
    setRetrying(false);
  }

  /** This page is there for a team and while the page is on: an owner alone leaves it after switching off. */
  async function leftBehind(values: FormValues): Promise<boolean> {
    if (values.on) return false;
    const me = await utils.viewer.flowko.business.me.fetch(undefined, { staleTime: 0 }).catch(() => null);
    return me !== null && !me.hidesCalScreens;
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setMissing([]);
    const privacyNotice = toPrivacyNotice(values.privacyNotice);
    setNoticeInvalid(privacyNotice === "invalid");
    if (privacyNotice === "invalid") {
      form.setFocus("privacyNotice");
      return;
    }
    try {
      const result = await mutation.mutateAsync({
        ...values,
        privacyNotice,
        expectedUpdatedAt: settings.updatedAt,
      });
      if (result.status === "missing") {
        setMissing(result.missing);
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.message === "settings_changed") await props.onStale();
      else showToast(t(saveErrorKey(error)), "error");
      return;
    }
    showToast(t("flowko_settings_saved"), "success");
    props.onSaved();
    if (await leftBehind(values)) router.push("/settings/podjetje/profil");
    else await readAgain();
  });

  return (
    <form noValidate onSubmit={onSubmit}>
      {refreshFailed && (
        <div role="alert" className="border-subtle border-x px-4 pt-6 sm:px-6">
          <Alert
            severity="warning"
            title={t("flowko_settings_refresh_failed")}
            actions={
              <Button type="button" color="secondary" loading={retrying} onClick={() => void retry()}>
                {t("flowko_settings_refresh")}
              </Button>
            }
          />
        </div>
      )}
      <div className={SECTION}>
        <SwitchRow control={form.control} name="on" label={t("flowko_online_settings_on")} />
        {missing.length > 0 && (
          <div
            role="alert"
            ref={missingRef}
            tabIndex={-1}
            className="text-error flex flex-col gap-1 text-sm outline-none">
            {missing.map((need) => (
              <p key={need}>{t(MISSING_KEYS[need])}</p>
            ))}
          </div>
        )}
        {!on && settings.phone !== null && (
          <p className="text-subtle text-sm">{t("flowko_online_settings_off_note")}</p>
        )}
        <PageLink slug={settings.slug} />
      </div>

      <div className={`${SECTION} border-t`}>
        <LimitSelect
          registration={form.register("noticeMinutes", { valueAsNumber: true })}
          label={t("flowko_online_settings_notice")}
          options={ONLINE_NOTICE_MINUTES.map((minutes) => ({
            value: minutes,
            text: t("flowko_online_settings_notice_option", { count: minutes / 60 }),
          }))}
        />
        <LimitSelect
          registration={form.register("horizonDays", { valueAsNumber: true })}
          label={t("flowko_online_settings_horizon")}
          options={ONLINE_HORIZON_DAYS.map((days) => ({
            value: days,
            text: t("flowko_online_settings_horizon_option", { days }),
          }))}
        />
        <LimitSelect
          registration={form.register("selfCancelHours", { valueAsNumber: true })}
          label={t("flowko_online_settings_deadline")}
          note={t("flowko_online_settings_deadline_note")}
          options={CANCEL_HOURS.map((hours) => ({
            value: hours,
            text: t("flowko_online_settings_notice_option", { count: hours }),
          }))}
        />
      </div>

      <div className={`${SECTION} border-t`}>
        <SwitchRow
          control={form.control}
          name="visitEmail"
          label={t("flowko_online_settings_email")}
          detail={
            settings.visitEmailTo === null
              ? undefined
              : t("flowko_online_settings_email_to", { email: settings.visitEmailTo, ...RAW })
          }
        />
      </div>

      <div className={`${SECTION} border-t`}>
        <Controller
          name="privacyNotice"
          control={form.control}
          render={({ field }) => (
            <PrivacyNoticeField
              value={field.value}
              fieldRef={field.ref}
              invalid={noticeInvalid}
              onChange={(value) => {
                field.onChange(value);
                setNoticeInvalid(false);
              }}
            />
          )}
        />
      </div>

      {settings.services.length > 0 && (
        <SwitchList
          title={t("flowko_online_settings_services")}
          note={t("flowko_online_settings_services_note")}>
          {settings.services.map((service, index) => (
            <li key={service.id} className="px-4 py-1">
              <SwitchRow
                control={form.control}
                name={`services.${index}.open`}
                label={service.name}
                detail={serviceDetail(service)}
              />
            </li>
          ))}
        </SwitchList>
      )}

      <SwitchList title={t("flowko_online_settings_workers")} note={t("flowko_online_settings_workers_note")}>
        {settings.workers.map((worker, index) => (
          <li key={worker.memberId} className="px-4 py-1">
            <SwitchRow control={form.control} name={`workers.${index}.online`} label={worker.displayName} />
          </li>
        ))}
      </SwitchList>

      <div className="border-subtle flex justify-end rounded-b-xl border px-4 py-4 sm:px-6">
        <Button
          type="submit"
          color="primary"
          className="h-11"
          loading={isSubmitting}
          disabled={!isDirty || isSubmitting || props.refreshing || refreshFailed}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}

export default function OnlineBookingView() {
  const { t } = useLocale();
  const query = trpc.viewer.flowko.business.onlineSettings.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const [changedNotice, setChangedNotice] = useState(false);

  if (!query.data) {
    if (query.error) {
      return (
        <div className="border-subtle flex flex-col items-start gap-3 rounded-b-xl border border-t-0 px-4 py-8 sm:px-6">
          <p className="text-error text-sm">{t("flowko_settings_load_error")}</p>
          <Button color="secondary" className="h-11" onClick={() => void query.refetch()}>
            {t("try_again")}
          </Button>
        </div>
      );
    }
    return (
      <div
        data-testid="flowko-online-settings-loading"
        className="border-subtle flex flex-col gap-6 rounded-b-xl border border-t-0 px-4 py-8 sm:px-6">
        <SkeletonText className="h-8 w-full" />
        <SkeletonText className="h-8 w-full" />
        <SkeletonText className="h-8 w-full" />
      </div>
    );
  }

  return (
    <div>
      {changedNotice && (
        <div className="border-subtle border-x px-4 pt-6 sm:px-6">
          <Alert severity="warning" title={t("flowko_settings_changed_notice")} />
        </div>
      )}
      <OnlineBookingForm
        key={new Date(query.data.updatedAt).getTime()}
        settings={query.data}
        refreshing={query.isFetching}
        onStale={async () => {
          await query.refetch();
          setChangedNotice(true);
        }}
        onSaved={() => setChangedNotice(false)}
      />
    </div>
  );
}
