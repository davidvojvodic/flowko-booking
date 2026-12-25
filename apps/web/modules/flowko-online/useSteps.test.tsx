// Flowko U42: the screens of a page and the browser's history as one, for a page with steps of its own (the booking page
// is played through in booking-steps.test.tsx).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSteps, type Way } from "./useSteps";

type Step = "shelf" | "book" | "page";
type State = { step: Step; book: string | null };
const STEPS = ["shelf", "book", "page"] as const;
/** Only the shelf can be shown before a book is chosen. */
const READING: Way<Step, State> = {
  steps: STEPS,
  start: { step: "shelf", book: null },
  moveTo: (state, step) => ({ ...state, step: state.book === null ? "shelf" : step }),
};

function Reader() {
  const { state, update, backTo } = useSteps(READING);
  return (
    <>
      <p role="status">{`${state.step} ${state.book ?? "-"}`}</p>
      <button type="button" onClick={() => update((now) => ({ ...now, step: "book", book: "Krpan" }))}>
        open
      </button>
      <button type="button" onClick={() => update((now) => ({ ...now, step: "page" }))}>
        read
      </button>
      <button type="button" onClick={() => backTo("shelf")}>
        shelf
      </button>
      <button type="button" onClick={() => update(() => READING.start)}>
        done
      </button>
    </>
  );
}

const shown = () => screen.getByRole("status").textContent;
const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** Something that leads to another entry of the history, and the wait until the browser is there. */
const travel = async (move: () => void) => {
  const arrived = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
  await act(async () => move());
  await act(async () => {
    await arrived;
  });
};

beforeEach(() => {
  window.history.pushState(null, "", "/reader");
});

describe("the steps of any page and the browser's history (U42)", () => {
  it("each step forward is one entry with nothing but its name; the browser goes one back and one forward", async () => {
    const pushed = vi.spyOn(window.history, "pushState");
    render(<Reader />);
    expect(pushed).not.toHaveBeenCalled();
    tap("open");
    tap("read");
    expect(pushed.mock.calls.map(([state]) => state)).toEqual([
      { flowkoStep: "book" },
      { flowkoStep: "page" },
    ]);
    pushed.mockRestore();
    await travel(() => window.history.back());
    expect(shown()).toBe("book Krpan");
    await travel(() => window.history.back());
    expect(shown()).toBe("shelf Krpan");
    expect(window.history.state).toBeNull();
    await travel(() => window.history.forward());
    expect(shown()).toBe("book Krpan");
  });

  it("the page's own button leads back to a step, with what was chosen", async () => {
    render(<Reader />);
    tap("open");
    tap("read");
    await travel(() => tap("shelf"));
    expect(shown()).toBe("shelf Krpan");
    expect(window.history.state).toBeNull();
  });

  it("a step that needs a choice is not reached without it, also with the browser's forward", async () => {
    render(<Reader />);
    tap("open");
    tap("read");
    await travel(() => tap("done"));
    expect(shown()).toBe("shelf -");
    await travel(() => window.history.go(2));
    expect(shown()).toBe("shelf -");
    await vi.waitFor(() => expect(window.history.state).toBeNull());
  });

  it("a reload starts at the first step and at its entry", async () => {
    const { unmount } = render(<Reader />);
    tap("open");
    tap("read");
    unmount();
    await travel(() => render(<Reader />));
    expect(shown()).toBe("shelf -");
    expect(window.history.state).toBeNull();
  });
});
