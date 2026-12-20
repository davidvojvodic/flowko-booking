// Flowko U32c: the lines of „Prepis iz zvezka“: one save per line, the next empty line at once, a problem stays on
// its own line, and only „Vseeno shrani“ sends the override.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DeskCreateInput, DeskWriteOutcome } from "./useDeskWrites";
import { usePaperQueue } from "./usePaperQueue";

type Outcome = DeskWriteOutcome<{ status: string }>;
const done: Outcome = { kind: "done", result: { status: "created" } };
const warning: Outcome = {
  kind: "confirm",
  problems: [{ kind: "outside_shift", step: 0 }],
  googleUnavailable: false,
};
const payload = (name: string): DeskCreateInput => ({
  workerMemberId: 2,
  serviceIds: [2],
  start: "2026-11-16T10:00:00.000Z",
  customer: { name, noContact: true },
  copied: true,
});

/** `create` answers when the test says so. */
function setup() {
  const answers: Array<(o: Outcome) => void> = [];
  const create = vi.fn((_input: DeskCreateInput) => new Promise<Outcome>((resolve) => answers.push(resolve)));
  const { result } = renderHook(() => usePaperQueue(create));
  const answer = async (outcome: Outcome) =>
    act(async () => {
      answers.shift()?.(outcome);
    });
  return {
    create,
    answer,
    queue: () => result.current,
    states: () => result.current.lines.map((l) => l.state),
  };
}

describe("usePaperQueue (U32c)", () => {
  it("starts with one empty line; a saved line stays and a new empty one is there before the answer", async () => {
    const { create, answer, queue, states } = setup();
    expect(states()).toEqual(["draft"]);
    act(() => queue().edit(queue().lines[0].id, { time: "930", customer: "Ana" }));
    act(() => void queue().submit(queue().lines[0].id, payload("Ana")));
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toEqual(payload("Ana"));
    expect(states()).toEqual(["saving", "draft"]);
    expect(queue().lines[1]).toMatchObject({ time: "", serviceIds: [], serviceText: "", customer: "" });
    await answer(done);
    expect(states()).toEqual(["saved", "draft"]);
    expect(queue().lines[0]).toMatchObject({ time: "930", customer: "Ana" });
  });

  it("one line at a time: nothing is sent while another line is being saved, and its text stays", async () => {
    const { create, answer, queue, states } = setup();
    act(() => void queue().submit(queue().lines[0].id, payload("Ana")));
    act(() => queue().edit(queue().lines[1].id, { customer: "Bor" }));
    let sent: boolean | undefined;
    act(() => {
      sent = queue().submit(queue().lines[1].id, payload("Bor"));
    });
    expect(sent).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
    expect(states()).toEqual(["saving", "draft"]);
    expect(queue().lines[1].customer).toBe("Bor");
    await answer(done);
    act(() => void queue().submit(queue().lines[1].id, payload("Bor")));
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("a warning keeps its reason; only confirm() sends the same line with the override", async () => {
    const { create, answer, queue, states } = setup();
    act(() => void queue().submit(queue().lines[0].id, payload("Ana")));
    await answer(warning);
    expect(states()).toEqual(["warning", "draft"]);
    expect(queue().lines[0].problems).toEqual([{ kind: "outside_shift", step: 0 }]);
    act(() => void queue().submit(queue().lines[0].id, payload("Ana")));
    expect(create.mock.calls[1][0].confirmOverride).toBeUndefined();
    await answer(warning);
    act(() => void queue().confirm(queue().lines[0].id));
    expect(create.mock.calls[2][0]).toEqual({ ...payload("Ana"), confirmOverride: true });
    await answer(done);
    expect(states()).toEqual(["saved", "draft"]);
  });

  it("a changed line forgets its warning, so the old one can no longer be confirmed", async () => {
    const { create, answer, queue, states } = setup();
    act(() => void queue().submit(queue().lines[0].id, payload("Ana")));
    await answer(warning);
    act(() => queue().edit(queue().lines[0].id, { time: "11" }));
    expect(states()).toEqual(["draft", "draft"]);
    act(() => void queue().confirm(queue().lines[0].id));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("a line that is being saved or is saved takes no more edits", async () => {
    const { answer, queue, states } = setup();
    act(() => void queue().submit(queue().lines[0].id, payload("Ana")));
    act(() => queue().edit(queue().lines[0].id, { time: "11" }));
    expect(states()).toEqual(["saving", "draft"]);
    await answer(done);
    act(() => queue().edit(queue().lines[0].id, { time: "11" }));
    expect(states()).toEqual(["saved", "draft"]);
  });

  it("an error names its text on the line; a wait for the member list too; the line can be removed", async () => {
    const { answer, queue, states } = setup();
    act(() => void queue().submit(queue().lines[0].id, payload("Ana")));
    await answer({ kind: "error", code: "in_past", message: "flowko_desk_error_in_past" });
    expect(states()).toEqual(["error", "draft"]);
    expect(queue().lines[0].code).toBe("in_past");
    expect(queue().lines[0].message).toBe("flowko_desk_error_in_past");
    act(() => void queue().submit(queue().lines[0].id, payload("Ana")));
    await answer({ kind: "needs_actor" });
    expect(queue().lines[0].message).toBe("flowko_desk_load_error");
    act(() => queue().remove(queue().lines[0].id));
    expect(states()).toEqual(["draft"]);
  });
});
