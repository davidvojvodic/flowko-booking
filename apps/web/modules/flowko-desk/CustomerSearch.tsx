// Flowko U35: „Poišči stranko“: the button on the calendar and its side panel, for „kdaj sem naročena?“ on the phone.
"use client";

import { type RefObject, useRef } from "react";

import { CUSTOMER_SEARCH_MAX, parseCustomerSearch } from "@calcom/lib/flowkoBusiness/customerSearch";
import { useDebounce } from "@calcom/lib/hooks/useDebounce";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Button } from "@calcom/ui/components/button";
import { Input } from "@calcom/ui/components/form";
import { Icon } from "@calcom/ui/components/icon";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@calcom/ui/components/sheet";
import { LOOKUP_DEBOUNCE_MS } from "./CustomerField";
import { CustomerSearchResults, CustomerSearchSkeleton, type OnChoose } from "./CustomerSearchResults";

export function CustomerSearch(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  text: string;
  onTextChange: (text: string) => void;
  onChoose: OnChoose;
  /** The button, for the focus when the chosen appointment is not there any more. */
  buttonRef: RefObject<HTMLButtonElement>;
  isPhone: boolean;
}) {
  const { t } = useLocale();
  const { text, onTextChange } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const typed = text.trim();
  const query = useDebounce(typed, LOOKUP_DEBOUNCE_MS);
  const enoughTyped = parseCustomerSearch(typed) !== null;
  const enoughAsked = parseCustomerSearch(query) !== null;
  // Escape, X and a tap outside come from the panel; the calendar closes it when a visit is chosen.
  const closedHere = useRef(false);

  return (
    <Sheet
      open={props.open}
      onOpenChange={(open) => {
        closedHere.current = !open;
        props.onOpenChange(open);
      }}>
      <SheetTrigger asChild ref={props.buttonRef}>
        <Button color="secondary" StartIcon="search" className={props.isPhone ? "h-11" : undefined}>
          {t("flowko_desk_search")}
        </Button>
      </SheetTrigger>
      <SheetContent
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // The field, not X; an earlier text is selected, so typing replaces it.
          event.preventDefault();
          inputRef.current?.focus();
          inputRef.current?.select();
        }}
        onCloseAutoFocus={(event) => {
          // After a choice the focus belongs to the appointment, not to the button.
          if (!closedHere.current) event.preventDefault();
        }}>
        {/* Not SheetHeader: its X has no name for a screen reader. */}
        <div className="flex items-center justify-between gap-4 pb-3">
          <SheetTitle>{t("flowko_desk_search")}</SheetTitle>
          <SheetClose asChild>
            <Button variant="icon" StartIcon="x" color="minimal" aria-label={t("close")} />
          </SheetClose>
        </div>
        <div className="relative">
          <Icon
            name="search"
            className="text-subtle pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
          />
          <Input
            ref={inputRef}
            type="text"
            name="flowko-desk-search"
            aria-label={t("flowko_desk_customer_search")}
            placeholder={t("flowko_desk_customer_search")}
            autoComplete="off"
            maxLength={CUSTOMER_SEARCH_MAX}
            className="h-11 pl-9 pr-11 text-base font-medium md:h-9 md:text-sm"
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
          />
          {text && (
            <Button
              variant="icon"
              StartIcon="x"
              color="minimal"
              aria-label={t("flowko_desk_search_clear")}
              className="absolute right-0 top-0 h-full w-11 md:w-9"
              onClick={() => {
                onTextChange("");
                inputRef.current?.focus();
              }}
            />
          )}
        </div>
        <SheetBody>
          {!enoughTyped && <p className="text-subtle text-sm">{t("flowko_desk_search_hint")}</p>}
          {enoughTyped && !enoughAsked && <CustomerSearchSkeleton />}
          {enoughTyped && enoughAsked && (
            <CustomerSearchResults typed={typed} query={query} onChoose={props.onChoose} />
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
