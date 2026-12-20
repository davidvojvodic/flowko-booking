// Flowko U32c: the lines of „Prepis iz zvezka“ and their queue: one save at a time and in page order while the desk
// types on, a problem stays on its own line, only „Vseeno shrani“ sends the override, a lost answer is looked up on
// the day before anything is sent again, and a page with open lines is never swapped for another one.
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";

import { ANA, BOR, DATE, booking, deskView, iso } from "./desk.fixture";
import type { DeskCreateInput, DeskWriteOutcome } from "./useDeskWrites";
import { type PaperPage, type PaperPayload, usePaperQueue } from "./usePaperQueue";

type Outcome = DeskWriteOutcome<{ status: string }>;
const done: Outcome = { kind: "done", result: { status: "created" } };
const overlap = (from: string, to: string): Outcome => ({
  kind: "confirm",
  problems: [
    { kind: "overlaps_booking", step: 0, with: { start: Date.parse(iso(from)), end: Date.parse(iso(to)) } },
  ],
  googleUnavailable: false,
});
const warning = overlap("10:00", "10:30");
const lost: Outcome = { kind: "error", code: "unknown", message: "something_went_wrong" };
const refused = (code: "in_past" | "duplicate_time" | "TOO_MANY_REQUESTS" | "UNAUTHORIZED"): Outcome => ({
  kind: "error",
  code,
  message: `flowko_desk_error_${code}`,
});

const input = (name: string): DeskCreateInput => ({
  workerMemberId: ANA,
  serviceIds: [2],
  start: iso("11:00"),
  customer: { name, noContact: true },
  copied: true,
});
const payload = (name: string): PaperPayload => ({ ...input(name), end: iso("11:30") });
/** The same save as the day shows it. */
const onDay = (name: string) =>
  booking({ bookingId: 900, memberId: ANA, customer: { name, phone: null, email: null } });

const page = (memberId = ANA, date = DATE): PaperPage => {
  const column = deskView({}, date).days[0].columns.find((c) => c.memberId === memberId);
  if (!column) throw new Error("fixture: column missing");
  return { date, column };
};

/** `create` answers when the test says so; `day` is what the next read of the day gives (null = it failed). */
function setup() {
  const answers: Array<(o: Outcome) => void> = [];
  const log: string[] = [];
  const day: { bookings: DeskBooking[] | null } = { bookings: [] };
  const makeCreate = (actor: string) =>
    vi.fn((sent: DeskCreateInput) => {
      log.push(`${actor}:${sent.customer.name}${sent.confirmOverride ? "!" : ""}`);
      return new Promise<Outcome>((resolve) => answers.push(resolve));
    });
  const create = makeCreate("Olga");
  const readDay = vi.fn(async () => {
    log.push("read");
    return day.bookings;
  });
  const refresh = vi.fn(async () => {
    log.push("refresh");
  });
  const props = { page: page() as PaperPage | null, create, readDay, refresh };
  const view = renderHook((p: typeof props) => usePaperQueue(p), { initialProps: props });
  const queue = () => view.result.current;
  const id = (n: number) => queue().lines[n - 1].id;
  return {
    create,
    makeCreate,
    readDay,
    refresh,
    day,
    log,
    queue,
    id,
    rerender: (over: Partial<typeof props>) => view.rerender({ ...props, ...over }),
    /** Answers the save in flight. Fails when there is none or more than one. */
    answer: async (outcome: Outcome) => {
      expect(answers).toHaveLength(1);
      await act(async () => {
        answers.shift()?.(outcome);
      });
    },
    inFlight: () => answers.length,
    states: () => queue().lines.map((l) => l.state),
    /** Types a customer into the last line and presses Enter. */
    enter: (name: string) => {
      const last = queue().lines[queue().lines.length - 1].id;
      act(() => queue().edit(last, { customer: name }));
      act(() => void queue().submit(last, payload(name)));
    },
  };
}

describe("usePaperQueue (U32c)", () => {
  it("starts with one empty line; a sent line stays and a new empty one is there before the answer", async () => {
    const { create, answer, queue, states, id } = setup();
    expect(states()).toEqual(["draft"]);
    act(() => queue().edit(id(1), { time: "930", customer: "Ana" }));
    act(() => void queue().submit(id(1), payload("Ana")));
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toEqual(input("Ana"));
    expect(create.mock.calls[0]).toHaveLength(2);
    expect(states()).toEqual(["saving", "draft"]);
    expect(queue().lines[1]).toMatchObject({ time: "", serviceIds: [], serviceText: "", customer: "" });
    await answer(done);
    expect(states()).toEqual(["saved", "draft"]);
    expect(queue().lines[0]).toMatchObject({ time: "930", customer: "Ana" });
  });

  it("five quick Enters: five saves in order, never two at once, one refresh at the end", async () => {
    const { answer, enter, inFlight, log, states, refresh, readDay } = setup();
    for (const name of ["A", "B", "C", "D", "E"]) enter(name);
    expect(states()).toEqual(["saving", "saving", "saving", "saving", "saving", "draft"]);
    for (let i = 1; i <= 5; i++) {
      expect(inFlight()).toBe(1);
      expect(refresh).not.toHaveBeenCalled();
      await answer(done);
    }
    expect(inFlight()).toBe(0);
    expect(states()).toEqual(["saved", "saved", "saved", "saved", "saved", "draft"]);
    expect(log).toEqual(["Olga:A", "Olga:B", "Olga:C", "Olga:D", "Olga:E", "refresh"]);
    expect(readDay).not.toHaveBeenCalled();
  });

  it("a line typed after a pause is sent at once and refreshed again", async () => {
    const { answer, enter, log } = setup();
    enter("A");
    await answer(done);
    enter("B");
    await answer(done);
    expect(log).toEqual(["Olga:A", "refresh", "Olga:B", "refresh"]);
  });

  it("line 2 overlaps line 1: it is marked after the day was read, lines 3 to 5 are saved", async () => {
    const { answer, enter, log, queue, states } = setup();
    for (const name of ["A", "B", "C", "D", "E"]) enter(name);
    await answer(done);
    await answer(warning);
    expect(states()).toEqual(["saved", "warning", "saving", "saving", "saving", "draft"]);
    expect(queue().lines[1].problems).toEqual(warning.kind === "confirm" && warning.problems);
    await answer(done);
    await answer(done);
    await answer(done);
    expect(states()).toEqual(["saved", "warning", "saved", "saved", "saved", "draft"]);
    expect(log).toEqual(["Olga:A", "Olga:B", "read", "Olga:C", "Olga:D", "Olga:E", "refresh"]);
  });

  it("a day that cannot be read does not hide the warning", async () => {
    const { answer, enter, readDay, states } = setup();
    readDay.mockRejectedValueOnce(new Error("x"));
    enter("A");
    await answer(warning);
    expect(states()).toEqual(["warning", "draft"]);
  });

  it("the same line twice in one go is sent once", async () => {
    const { answer, create, queue, states, id } = setup();
    const first = id(1);
    const { submit } = queue();
    const taken: boolean[] = [];
    act(() => {
      taken.push(submit(first, payload("Ana")), submit(first, payload("Ana")));
    });
    expect(taken).toEqual([true, false]);
    await answer(done);
    act(() => void submit(first, payload("Ana")));
    expect(create).toHaveBeenCalledTimes(1);
    expect(states()).toEqual(["saved", "draft"]);
  });

  describe("„Vseeno shrani“", () => {
    it("only confirm() sends the same line with the override; a second submit does not", async () => {
      const { create, answer, enter, queue, states, id } = setup();
      enter("Ana");
      await answer(warning);
      act(() => void queue().submit(id(1), payload("Ana")));
      expect(create.mock.calls[1][0].confirmOverride).toBeUndefined();
      await answer(warning);
      act(() => void queue().confirm(id(1)));
      expect(create.mock.calls[2][0]).toEqual({ ...input("Ana"), confirmOverride: true });
      await answer(done);
      expect(states()).toEqual(["saved", "draft"]);
    });

    it("a changed line forgets its warning, and its next save carries no override", async () => {
      const { create, answer, enter, queue, states, id } = setup();
      enter("Ana");
      await answer(warning);
      act(() => queue().edit(id(1), { time: "11" }));
      expect(states()).toEqual(["draft", "draft"]);
      act(() => void queue().confirm(id(1)));
      expect(create).toHaveBeenCalledTimes(1);
      act(() => void queue().submit(id(1), payload("Ana")));
      expect(create.mock.calls[1][0]).toEqual(input("Ana"));
    });

    it("while other lines are on their way it waits its turn, before the lines below it", async () => {
      const { answer, enter, inFlight, log, queue, id } = setup();
      enter("A");
      await answer(warning);
      for (const name of ["B", "C"]) enter(name);
      act(() => void queue().confirm(id(1)));
      expect(inFlight()).toBe(1);
      await answer(done);
      await answer(done);
      await answer(done);
      expect(log).toEqual(["Olga:A", "read", "Olga:B", "Olga:A!", "Olga:C", "refresh"]);
    });
  });

  describe("a lost answer", () => {
    it("the appointment is on the day: saved, without a second save", async () => {
      const { answer, create, day, enter, log, states } = setup();
      enter("Ana");
      day.bookings = [onDay("Ana")];
      await answer(lost);
      expect(states()).toEqual(["saved", "draft"]);
      expect(create).toHaveBeenCalledTimes(1);
      expect(log).toEqual(["Olga:Ana", "read", "refresh"]);
    });

    it("not on the day: not saved; the retry reads the day again and then sends the same line", async () => {
      const { answer, create, enter, log, queue, states, id } = setup();
      enter("Ana");
      enter("Bor");
      await answer(lost);
      expect(states()).toEqual(["error", "saving", "draft"]);
      // The day was read and it is not there, so „Ni shranjeno“ is right.
      expect(queue().lines[0]).toMatchObject({ code: "unknown", message: "something_went_wrong" });
      await answer(done);
      log.length = 0;
      act(() => void queue().retry(id(1)));
      expect(states()).toEqual(["saving", "saved", "draft"]);
      await act(async () => undefined);
      await answer(done);
      expect(log).toEqual(["read", "Olga:Ana", "refresh"]);
      expect(create.mock.calls[2][0]).toEqual(input("Ana"));
      expect(states()).toEqual(["saved", "saved", "draft"]);
    });

    it("it turned up on the day before the retry: saved, without a second save", async () => {
      const { answer, create, day, enter, queue, states, id } = setup();
      enter("Ana");
      await answer(lost);
      day.bookings = [onDay("Ana")];
      await act(async () => void queue().retry(id(1)));
      expect(states()).toEqual(["saved", "draft"]);
      expect(create).toHaveBeenCalledTimes(1);
    });

    it("another customer with a name only at that time is not this line", async () => {
      const { answer, day, enter, states } = setup();
      enter("Ana");
      day.bookings = [onDay("Bor")];
      await answer(lost);
      expect(states()).toEqual(["error", "draft"]);
    });

    it.each([
      ["duplicate_time", refused("duplicate_time")],
      ["an overlap with itself", overlap("11:00", "11:30")],
    ])("the first try lands during the retry (%s): saved", async (_what, outcome) => {
      const { answer, create, day, enter, queue, states, id } = setup();
      enter("Ana");
      await answer(lost);
      await act(async () => void queue().retry(id(1)));
      day.bookings = [onDay("Ana")];
      await answer(outcome);
      expect(states()).toEqual(["saved", "draft"]);
      expect(create).toHaveBeenCalledTimes(2);
    });

    it("a refusal of a first try is not looked up: the appointment there is somebody else's entry", async () => {
      const { answer, day, enter, states, readDay } = setup();
      enter("Ana");
      day.bookings = [onDay("Ana")];
      await answer(refused("duplicate_time"));
      expect(states()).toEqual(["error", "draft"]);
      expect(readDay).not.toHaveBeenCalled();
    });

    it("the day cannot be read (session expired): nothing is sent until it can", async () => {
      const { answer, create, day, enter, queue, states, id } = setup();
      day.bookings = null;
      enter("Ana");
      await answer(lost);
      expect(states()).toEqual(["error", "draft"]);
      const unclear = { code: "unknown", message: "flowko_desk_paper_unclear" };
      expect(queue().lines[0]).toMatchObject(unclear);
      await act(async () => void queue().retry(id(1)));
      expect(states()).toEqual(["error", "draft"]);
      expect(queue().lines[0]).toMatchObject(unclear);
      expect(create).toHaveBeenCalledTimes(1);
      day.bookings = [];
      await act(async () => void queue().retry(id(1)));
      expect(create).toHaveBeenCalledTimes(2);
      await answer(done);
      expect(states()).toEqual(["saved", "draft"]);
    });

    it("the line cannot be changed or sent by Enter meanwhile, so a saved one is never entered twice", async () => {
      const { answer, create, enter, queue, states, id } = setup();
      enter("Ana");
      await answer(lost);
      act(() => queue().edit(id(1), { time: "11" }));
      let taken: boolean | undefined;
      act(() => {
        taken = queue().submit(id(1), { ...payload("Ana"), start: iso("12:00") });
      });
      expect(taken).toBe(false);
      expect(states()).toEqual(["error", "draft"]);
      expect(queue().lines[0].time).toBe("");
      expect(create).toHaveBeenCalledTimes(1);
    });
  });

  describe("no answer at all", () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

    it("after 45 s a save is a lost answer: the day is read and the lines below go on", async () => {
      vi.useFakeTimers();
      const { create, enter, log, queue, states } = setup();
      enter("Ana");
      enter("Bor");
      await pass(44_999);
      expect(states()).toEqual(["saving", "saving", "draft"]);
      await pass(1);
      expect(states()).toEqual(["error", "saving", "draft"]);
      expect(queue().lines[0]).toMatchObject({ code: "unknown", message: "something_went_wrong" });
      expect(log).toEqual(["Olga:Ana", "read", "Olga:Bor"]);
      expect(create).toHaveBeenCalledTimes(2);
    });

    it("a day that is never read either: it is not clear", async () => {
      vi.useFakeTimers();
      const { enter, queue, readDay } = setup();
      readDay.mockReturnValue(new Promise(() => undefined));
      enter("Ana");
      await pass(90_000);
      expect(queue().lines[0]).toMatchObject({ state: "error", message: "flowko_desk_paper_unclear" });
    });
  });

  it("settling: every open line is on its way; typed text, a warning or an error ends it", async () => {
    const { answer, enter, queue, id } = setup();
    expect(queue().settling).toBe(false);
    enter("A");
    enter("B");
    expect(queue().settling).toBe(true);
    act(() => queue().edit(id(3), { time: "9" }));
    expect(queue().settling).toBe(false);
    act(() => queue().edit(id(3), { time: "" }));
    expect(queue().settling).toBe(true);
    await answer(warning);
    expect(queue().settling).toBe(false);
    act(() => queue().remove(id(1)));
    expect(queue().settling).toBe(true);
    await answer(done);
    expect(queue().settling).toBe(false);
  });

  it.each([
    "TOO_MANY_REQUESTS",
    "UNAUTHORIZED",
  ] as const)("%s: the line stays and can be sent again; nothing needs to be looked up", async (code) => {
    const { answer, create, enter, queue, states, readDay, id } = setup();
    enter("Ana");
    await answer(refused(code));
    expect(states()).toEqual(["error", "draft"]);
    expect(queue().lines[0]).toMatchObject({ customer: "Ana", code });
    act(() => void queue().retry(id(1)));
    expect(create.mock.calls[1][0]).toEqual(input("Ana"));
    await answer(done);
    expect(states()).toEqual(["saved", "draft"]);
    expect(readDay).not.toHaveBeenCalled();
  });

  it("an error names its text on the line; a wait for the member list too; the line can be removed", async () => {
    const { answer, enter, queue, states, id } = setup();
    enter("Ana");
    await answer(refused("in_past"));
    expect(queue().lines[0]).toMatchObject({ code: "in_past", message: "flowko_desk_error_in_past" });
    act(() => void queue().submit(id(1), payload("Ana")));
    await answer({ kind: "needs_actor" });
    expect(queue().lines[0].message).toBe("flowko_desk_load_error");
    act(() => queue().remove(id(1)));
    expect(states()).toEqual(["draft"]);
  });

  it("a line on its way or saved takes no edits and cannot be removed", async () => {
    const { answer, enter, queue, states, id } = setup();
    enter("A");
    enter("B");
    // The callbacks of an earlier render change nothing either.
    const stale = queue();
    act(() => {
      stale.edit(id(1), { time: "11" });
      stale.remove(id(1));
      stale.remove(id(2));
    });
    expect(states()).toEqual(["saving", "saving", "draft"]);
    await answer(done);
    await answer(done);
    act(() => {
      stale.edit(id(1), { time: "11" });
      stale.remove(id(1));
    });
    expect(states()).toEqual(["saved", "saved", "draft"]);
    expect(queue().lines[0].time).toBe("");
  });

  it("each line is recorded for the person chosen when Enter was pressed", async () => {
    const { answer, enter, log, makeCreate, rerender } = setup();
    enter("A");
    enter("B");
    rerender({ create: makeCreate("Cene") });
    enter("C");
    await answer(done);
    await answer(done);
    await answer(done);
    expect(log).toEqual(["Olga:A", "Olga:B", "Cene:C", "refresh"]);
  });

  describe("counter and page", () => {
    it("counts saved and open lines: anything typed, on its way, with a warning or an error", async () => {
      const { answer, enter, queue, id } = setup();
      const counts = () => [queue().saved, queue().open];
      expect(counts()).toEqual([0, 0]);
      act(() => queue().edit(id(1), { time: "9" }));
      expect(counts()).toEqual([0, 1]);
      act(() => queue().edit(id(1), { time: " " }));
      expect(counts()).toEqual([0, 0]);
      act(() => queue().edit(id(1), { serviceIds: [2] }));
      expect(counts()).toEqual([0, 1]);
      enter("A");
      enter("B");
      enter("C");
      expect(counts()).toEqual([0, 3]);
      await answer(done);
      await answer(warning);
      await answer(refused("in_past"));
      expect(counts()).toEqual([1, 2]);
      act(() => queue().edit(id(4), { serviceText: "fe" }));
      expect(counts()).toEqual([1, 3]);
    });

    it("another date or worker starts an empty page once no line is open", async () => {
      const { answer, enter, queue, rerender, states } = setup();
      enter("A");
      await answer(done);
      rerender({ page: page(ANA, "2026-11-17") });
      expect(states()).toEqual(["draft"]);
      expect(queue().page?.date).toBe("2026-11-17");
      enter("B");
      await answer(done);
      rerender({ page: page(BOR, "2026-11-17") });
      expect(states()).toEqual(["draft"]);
      rerender({ page: null });
      expect(queue().page).toBeNull();
    });

    it("a page with open lines stays, whatever the desk shows; it goes when the last one is saved", async () => {
      const { answer, enter, queue, rerender, states } = setup();
      enter("A");
      rerender({ page: page(BOR) });
      expect(queue().page?.column.memberId).toBe(ANA);
      expect(states()).toEqual(["saving", "draft"]);
      await answer(done);
      expect(queue().page?.column.memberId).toBe(BOR);
      expect(states()).toEqual(["draft"]);
    });

    it("the page follows its own worker's newest column", () => {
      const { queue, rerender } = setup();
      const shorter = { ...page(), column: { ...page().column, shifts: [] } };
      rerender({ page: shorter });
      expect(queue().page?.column.shifts).toEqual([]);
    });

    it("discard: waiting lines are not sent; the one on its way ends and the day is refreshed", async () => {
      const { answer, create, enter, inFlight, queue, refresh, states } = setup();
      enter("A");
      enter("B");
      act(() => queue().discard());
      expect(states()).toEqual(["draft"]);
      expect(queue().open).toBe(0);
      await answer(done);
      expect(inFlight()).toBe(0);
      expect(create).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(states()).toEqual(["draft"]);
      expect(queue().saved).toBe(0);
    });
  });
});
