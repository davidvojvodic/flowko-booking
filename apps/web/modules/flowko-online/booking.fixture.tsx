// Flowko U41: the booking page for whole-screen tests: a salon with three people, the answers of its three requests
// (a test changes them in `answers`), and what a visitor does.
import type { OnlinePage, OnlineService } from "@calcom/lib/flowkoBusiness/online";
import type {
  OnlineDayInput,
  OnlineOverviewInput,
  OnlineSaveInput,
} from "@calcom/lib/flowkoBusiness/onlineRequests";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, vi } from "vitest";
import OnlinePageView from "./online-page-view";

const service = (id: number, name: string, minutes: number, workerIds: number[]): OnlineService => ({
  id,
  name,
  category: null,
  minutes,
  priceCents: 2500,
  workerIds,
});
export const [MAJA, PETRA, NEJC] = [1, 2, 3];
export const PAGE: Extract<OnlinePage, { on: true }> = {
  on: true,
  salon: { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" },
  privacyHref: "/salon-lina/zasebnost",
  cancelHours: 24,
  services: [
    service(10, "Striženje", 45, [MAJA, PETRA, NEJC]),
    service(11, "Barvanje & nega", 105, [MAJA, PETRA]),
    service(12, "Manikura", 60, [PETRA]),
  ],
  closedServices: [],
};

// Thursday, 14 January 2027, in Ljubljana (UTC+1)
export const OVERVIEW = {
  code: "ok",
  timeZone: "Europe/Ljubljana",
  horizonDays: 60,
  firstDate: "2027-01-14",
  lastDate: "2027-03-15",
  workers: [
    {
      id: MAJA,
      name: "Maja",
      firstStart: "2027-01-15T07:00:00.000Z",
      dates: ["2027-01-15", "2027-01-19", "2027-02-02"],
    },
    {
      id: PETRA,
      name: "Petra Žagar-Novak",
      firstStart: "2027-01-14T14:15:00.000Z",
      dates: ["2027-01-14", "2027-01-19"],
    },
    { id: NEJC, name: "Nejc", firstStart: "2027-01-16T08:00:00.000Z", dates: ["2027-01-16"] },
  ],
};
export type Overview = typeof OVERVIEW;
export const NINE = "2027-01-19T08:00:00.000Z";
export const ONE = "2027-01-19T12:00:00.000Z";
export const DAY = {
  code: "ok",
  timeZone: "Europe/Ljubljana",
  starts: [NINE, "2027-01-19T10:45:00.000Z", ONE],
};

export const SAVED = {
  code: "saved",
  timeZone: "Europe/Ljubljana",
  date: "2027-01-19",
  start: ONE,
  end: "2027-01-19T12:45:00.000Z",
  services: ["Striženje"],
  worker: "Maja",
};

export type Answer = { status?: number; body: unknown } | Error;
type Input = OnlineOverviewInput & Partial<OnlineDayInput> & Partial<OnlineSaveInput>;
export const ok = (body: unknown): Answer => ({ body });
/** Every request of the page, in order. */
export const asked: { path: string; input: Input }[] = [];
export const answers: {
  overview: (input: OnlineOverviewInput) => Answer | Promise<Answer>;
  day: (input: OnlineDayInput) => Answer | Promise<Answer>;
  save: (input: OnlineSaveInput) => Answer | Promise<Answer>;
} = { overview: () => ok(OVERVIEW), day: () => ok(DAY), save: () => ok(SAVED) };

export const givenUp = (signal: AbortSignal | undefined) =>
  new Promise<never>((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });

/** Before each test: the page's address, the usual answers and nothing asked yet. */
export function openSalon(): void {
  asked.length = 0;
  answers.overview = () => ok(OVERVIEW);
  answers.day = () => ok(DAY);
  answers.save = () => ok(SAVED);
  window.history.replaceState(null, "", "/salon-lina");
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal(
    "fetch",
    async (url: string, init: { method: string; body: string; signal?: AbortSignal }) => {
      expect(init.method).toBe("POST");
      const path = url.replace("/api/flowko/rezervacija/", "");
      const input = JSON.parse(init.body);
      asked.push({ path, input });
      const reply = { pregled: answers.overview, dan: answers.day, termin: answers.save }[path];
      if (!reply) throw new Error(`no such request: ${path}`);
      const answer = await Promise.race([reply(input), givenUp(init.signal)]);
      if (answer instanceof Error) throw answer;
      return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
    }
  );
}

export const plain = (element: Element | null | undefined) =>
  element?.textContent?.replaceAll("\u00a0", " ").replaceAll("\u202f", " ");
/** Every day with its time on the screen, „petek, 15. januar, ob 13:00“. */
export const daysWithTimes = () => screen.getAllByTestId("flowko-when").map(plain);
export const show = (page: OnlinePage = PAGE) => render(<OnlinePageView page={page} slug="salon-lina" />);
export const heading = () => screen.getByRole("heading", { level: 2 });
export const button = (name: string | RegExp) => screen.getByRole("button", { name });
export const tap = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(button(name));
  });
};
export const choose = async (...names: string[]) => {
  for (const name of names) await tap(new RegExp(`^${name}`));
};
export const people = () =>
  within(screen.getByRole("list", { name: "Izberite izvajalca" }))
    .getAllByRole("button")
    .map(plain);
export const times = () => screen.getAllByRole("button", { name: /^\d\d:\d\d$/ }).map(plain);
export const bar = () => plain(screen.getByRole("status"));
export const goBack = async (move: () => void = () => window.history.back()) => {
  const arrived = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
  // two scopes: what the move sets off runs only once the first one ends
  await act(async () => move());
  await act(async () => {
    await arrived;
  });
};
/** The visitor has chosen „Striženje“ and goes on to the people. */
export const toPeople = async (...names: string[]) => {
  await choose(...(names.length > 0 ? names : ["Striženje"]));
  await tap("Naprej");
};
export const toTimes = async (person: RegExp = /^Maja/) => {
  await toPeople();
  await tap(person);
};
/** … and for Maja on Tuesday, 19 January, at 13:00. */
export const toDetails = async () => {
  await toTimes();
  await tap("torek, 19. januar");
  await tap("13:00");
};
