// Flowko U42: „Vaš termin“ for whole-screen tests of moving a visit: a visit on Friday, 15 January 2027, at 13:00, and the
// answers of the requests (a test changes them in `answers`). What a visitor does is in booking.fixture.tsx.
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import type { MoveDayInput, MoveOverviewInput } from "@calcom/lib/flowkoBusiness/moveRequests";
import { type RenderResult, render, screen } from "@testing-library/react";
import { expect, vi } from "vitest";
import { type Answer, ok, plain } from "../flowko-online/booking.fixture";
import VisitView from "./visit-view";

export const UID = "visit-uid";
/** 15 January 2027 at 13:00 in Ljubljana. */
export const FROM = "2027-01-15T12:00:00.000Z";
export const VISIT: VisitPage = {
  salon: { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" },
  bookAgain: "salon-lina",
  state: { is: "open" },
  date: "2027-01-15",
  time: "13:00",
  services: ["Striženje", "Barvanje & nega"],
  minutes: 45,
  worker: "Maja",
  priceCents: 2500,
  moveFrom: FROM,
};

export const OVERVIEW = {
  code: "ok",
  timeZone: "Europe/Ljubljana",
  firstDate: "2027-01-12",
  lastDate: "2027-03-13",
  dates: ["2027-01-13", "2027-01-15", "2027-01-19", "2027-02-02"],
};
/** Of 15 January: 9:00 and 13:30. */
export const DAY = { code: "ok", starts: ["2027-01-15T08:00:00.000Z", "2027-01-15T12:30:00.000Z"] };

type Input = MoveOverviewInput & Partial<MoveDayInput>;
/** Every request for free times, in order. */
export const asked: { path: string; input: Input }[] = [];
export const answers: {
  overview: (input: MoveOverviewInput) => Answer | Promise<Answer>;
  day: (input: MoveDayInput) => Answer | Promise<Answer>;
  cancel: () => Promise<Response>;
} = { overview: () => ok(OVERVIEW), day: () => ok(DAY), cancel: async () => cancelledNow() };
const cancelledNow = () => new Response(JSON.stringify({ success: true }));

/** Before each test: the page's address, the usual answers and nothing asked yet. */
export function openLink(): void {
  asked.length = 0;
  answers.overview = () => ok(OVERVIEW);
  answers.day = () => ok(DAY);
  answers.cancel = async () => cancelledNow();
  window.history.pushState(null, "", "/booking/visit-uid");
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (url: string, init: { method: string; body: string }) => {
    if (url === "/api/csrf") return new Response(JSON.stringify({ csrfToken: "token" }));
    if (url === "/api/cancel") return answers.cancel();
    expect(init.method).toBe("POST");
    const path = url.replace("/api/flowko/prestavitev/", "");
    const input = JSON.parse(init.body);
    asked.push({ path, input });
    const reply = { pregled: answers.overview, dan: answers.day }[path];
    if (!reply) throw new Error(`no such request: ${path}`);
    const answer = await reply(input);
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  });
}

export const page = (over: Partial<VisitPage> = {}) => <VisitView visit={{ ...VISIT, ...over }} uid={UID} />;
export const show = (over: Partial<VisitPage> = {}): RenderResult => render(page(over));
/** The line with the time the visit has now. */
export const present = () => plain(screen.getByText(/^Dosedanji termin:/));
