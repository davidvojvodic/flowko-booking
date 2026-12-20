// Flowko U32c: a text cell of „Prepis iz zvezka“ with a list below it (services, earlier customers). Focus stays in the
// text; the arrows move through the list, Enter or Tab takes the marked row, Escape closes it. With `firstIsActive` a
// typed text marks the first row by itself (services); without it nothing is taken unless the desk marks it (customers:
// what is typed always wins). Enter with no marked row is the line's Enter. A row that was marked and is gone because the
// list changed is never skipped silently: Enter and Tab then do nothing until the list is there, and once more after it.
import type { KeyboardEvent, ReactNode, Ref } from "react";
import { useEffect, useId, useRef, useState } from "react";

import classNames from "@calcom/ui/classNames";

export type PaperOption = { key: string; label: string; hint?: string };

export const PAPER_INPUT_CLASS =
  "text-emphasis placeholder:text-muted h-10 w-full rounded-sm border-0 bg-transparent px-2 text-sm focus:ring-2 focus:ring-inset focus:ring-brand-default";

export function PaperCombobox(props: {
  label: string;
  value: string;
  options: PaperOption[];
  firstIsActive?: boolean;
  /** The list for the text is on its way. */
  loading?: boolean;
  /** Which capitals a tablet's keyboard makes by itself. */
  capitals: "off" | "words";
  placeholder?: string;
  maxLength?: number;
  invalid: boolean;
  describedBy?: string;
  inputRef: Ref<HTMLInputElement>;
  onChange: (text: string) => void;
  onPick: (key: string) => void;
  onEnter: () => void;
  onFocusChange?: (focused: boolean) => void;
  /** Keys of one cell only („+“, Backspace); `pickActive` takes the marked row, if there is one. */
  onKey?: (event: KeyboardEvent<HTMLInputElement>, pickActive: () => void) => void;
  /** Shown between the text and the list, so the open list never covers it (what was understood, a mistake). */
  children?: ReactNode;
}) {
  const { options, value } = props;
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [markedKey, setMarkedKey] = useState<string | null>(null);

  const shown = open && options.length > 0;
  const marked = options.findIndex((o) => o.key === markedKey);
  const active = !shown ? -1 : marked >= 0 ? marked : props.firstIsActive && value.trim() !== "" ? 0 : -1;

  const markGone = open && markedKey !== null && marked < 0;

  useEffect(() => {
    if (active >= 0) listRef.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const pick = (key: string) => {
    setOpen(false);
    setMarkedKey(null);
    props.onPick(key);
  };
  const pickActive = () => {
    if (active >= 0) pick(options[active].key);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    props.onKey?.(event, pickActive);
    if (event.defaultPrevented) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (options.length === 0) return;
      const from = active < 0 && event.key === "ArrowUp" ? 0 : active;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setMarkedKey(options[(from + step + options.length) % options.length].key);
    } else if (markGone && (event.key === "Enter" || event.key === "Tab")) {
      event.preventDefault();
      if (!props.loading) setMarkedKey(null);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (active >= 0) pickActive();
      else props.onEnter();
    } else if (event.key === "Tab") {
      pickActive();
    } else if (event.key === "Escape" && (shown || markGone)) {
      event.preventDefault();
      setOpen(false);
      setMarkedKey(null);
    }
  };

  return (
    <div className="relative">
      <input
        ref={props.inputRef}
        type="text"
        role="combobox"
        aria-label={props.label}
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={shown ? listId : undefined}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={props.invalid || undefined}
        aria-describedby={props.describedBy}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize={props.capitals}
        spellCheck={false}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        value={value}
        className={PAPER_INPUT_CLASS}
        onChange={(e) => {
          setOpen(true);
          setMarkedKey(null);
          props.onChange(e.target.value);
        }}
        onFocus={() => {
          setOpen(true);
          props.onFocusChange?.(true);
        }}
        onBlur={() => {
          setOpen(false);
          setMarkedKey(null);
          props.onFocusChange?.(false);
        }}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {props.children}
      {shown && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={props.label}
          className="border-subtle bg-default absolute left-0 top-full z-50 mt-1 max-h-60 w-max min-w-full max-w-xs overflow-y-auto rounded-md border py-1 shadow-lg">
          {options.map((o, i) => (
            <li
              key={o.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // The cell keeps the focus, so the click is not lost to its blur.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o.key)}
              className={classNames(
                "text-emphasis flex min-h-10 cursor-pointer flex-col justify-center px-3 py-1.5 text-sm",
                i === active ? "bg-emphasis" : "hover:bg-subtle"
              )}>
              <span>{o.label}</span>
              {o.hint && <span className="text-subtle text-xs">{o.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
