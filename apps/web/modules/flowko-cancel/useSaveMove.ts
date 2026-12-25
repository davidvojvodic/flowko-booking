// Flowko U42: „Potrdi prestavitev“, one at a time. The request names the time the customer saw and the new one, so sending
// it again moves the visit once and is answered like the first. Without the save's own answer (no connection, no reply in
// time, a server error) nobody knows whether the visit was moved: the page asks once more by itself, and only then says so.
"use client";

import type { MoveSaveAnswer, MoveSaveInput } from "@calcom/lib/flowkoBusiness/moveRequests";
import { useRef, useState } from "react";
import { postOnline } from "../flowko-online/postOnline";

/** Longer than the save may take on the server, Google included. */
const PATIENCE_MS = 20_000;

export type MoveOutcome = MoveSaveAnswer | { code: "unknown" };

export function useSaveMove(): {
  busy: boolean;
  /** What came of it, or null when a move is on its way already. */
  save: (move: MoveSaveInput) => Promise<MoveOutcome | null>;
} {
  const [busy, setBusy] = useState(false);
  const onItsWay = useRef(false);
  /** A request went out whose answer never came, and no answer since has said where the visit stands. */
  const lost = useRef(false);

  async function askTwice(body: string): Promise<MoveOutcome> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const reply = await postOnline("prestavitev/termin", body, PATIENCE_MS);
      const answer = reply?.status === 200 ? (reply.answer as MoveSaveAnswer) : null;
      if (answer !== null && answer.code !== "failed") {
        lost.current = false;
        return answer;
      }
      // It did not work, or there were too many requests. That is true of this request only: an earlier one whose answer
      // was lost may still get through.
      const refused = answer !== null || reply?.status === 429;
      if (refused && !lost.current) return { code: "failed" };
      lost.current = true;
    }
    return { code: "unknown" };
  }

  async function save(move: MoveSaveInput): Promise<MoveOutcome | null> {
    if (onItsWay.current) return null;
    onItsWay.current = true;
    setBusy(true);
    const outcome = await askTwice(JSON.stringify(move));
    onItsWay.current = false;
    setBusy(false);
    return outcome;
  }

  return { busy, save };
}
