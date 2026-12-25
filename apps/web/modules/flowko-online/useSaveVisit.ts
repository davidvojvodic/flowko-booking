// Flowko U41: „Rezerviraj termin“, one at a time. The form key belongs to the choice of services, person and time: it is
// new when one of them changes, and the same while the same choice is sent again, so a visit whose answer got lost on
// the way is answered once more and never booked twice.
"use client";

import type { OnlineSaveAnswer, OnlineSaveInput } from "@calcom/lib/flowkoBusiness/onlineRequests";
import { useRef, useState } from "react";
import { v4 as uuid } from "uuid";
import { postOnline } from "./postOnline";

/** Longer than the save may take on the server, Google included. */
const PATIENCE_MS = 20_000;

export function useSaveVisit(): {
  busy: boolean;
  /** The answer, or null when a visit is on its way already. */
  save: (visit: Omit<OnlineSaveInput, "formKey">) => Promise<OnlineSaveAnswer | null>;
} {
  const [busy, setBusy] = useState(false);
  const onItsWay = useRef(false);
  const form = useRef<{ choice: string; key: string } | null>(null);

  async function save(visit: Omit<OnlineSaveInput, "formKey">): Promise<OnlineSaveAnswer | null> {
    if (onItsWay.current) return null;
    onItsWay.current = true;
    setBusy(true);
    const choice = JSON.stringify([visit.serviceIds, visit.workerId, visit.start]);
    if (form.current?.choice !== choice) form.current = { choice, key: uuid() };
    const reply = await postOnline(
      "rezervacija/termin",
      JSON.stringify({ ...visit, formKey: form.current.key }),
      PATIENCE_MS
    );
    onItsWay.current = false;
    setBusy(false);
    if (reply?.answer.code === "too_many") return { code: "notNow" };
    // Anything else but an answer of the save itself: nobody knows more than that it did not work.
    if (reply?.status !== 200) return { code: "failed" };
    const answer = reply.answer as OnlineSaveAnswer;
    // „changed“ too: the key may stand for a visit already, and the same key would only bring the same answer again.
    if (answer.code === "saved" || answer.code === "changed") form.current = null;
    return answer;
  }

  return { busy, save };
}
