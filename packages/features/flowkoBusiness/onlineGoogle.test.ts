// Flowko U41: Google busy time for the public free times: at most 3 seconds, an answer kept for 60 seconds.
import type { Interval } from "@calcom/lib/flowkoSalon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GoogleBusy } from "./bookingDay";
import { keepingGoogle, MAX_KEPT_ANSWERS } from "./onlineGoogle";

const range: Interval = { start: 1_000, end: 9_000 };
const busy: GoogleBusy = { busy: [{ start: 2_000, end: 3_000 }], unavailable: false };
const failed: GoogleBusy = { busy: [range], unavailable: true };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("keepingGoogle", () => {
  it("asks once per person and keeps the answer for 60 seconds", async () => {
    const ask = vi.fn(async () => busy);
    const kept = keepingGoogle(ask);
    expect(await kept(1, range)).toEqual(busy);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(await kept(1, range)).toEqual(busy);
    expect(ask).toHaveBeenCalledTimes(1);
    await kept(2, range);
    expect(ask.mock.calls).toEqual([
      [1, range],
      [2, range],
    ]);
    await vi.advanceTimersByTimeAsync(1);
    await kept(1, range);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("answers a shorter time from a longer one, never the other way round", async () => {
    const ask = vi.fn(async () => busy);
    const kept = keepingGoogle(ask);
    await kept(1, range);
    await kept(1, { start: 2_000, end: 3_000 });
    expect(ask).toHaveBeenCalledTimes(1);
    await kept(1, { start: 1_000, end: 9_001 });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("two reads at once share one question, and a slow answer serves the next read", async () => {
    let answer: (value: GoogleBusy) => void = () => undefined;
    const ask = vi.fn(() => new Promise<GoogleBusy>((resolve) => (answer = resolve)));
    const kept = keepingGoogle(ask);
    const both = [kept(1, range), kept(1, range)];
    await vi.advanceTimersByTimeAsync(5_000);
    answer(busy);
    expect(await Promise.all(both)).toEqual([busy, busy]);
    expect(await kept(1, range)).toEqual(busy);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("does not keep a failure: the next read asks again", async () => {
    const ask = vi.fn<(userId: number, range: Interval) => Promise<GoogleBusy>>();
    ask.mockResolvedValueOnce(failed).mockRejectedValueOnce(new Error("no answer")).mockResolvedValue(busy);
    const kept = keepingGoogle(ask);
    expect(await kept(1, range)).toEqual(failed);
    await expect(kept(1, range)).rejects.toThrow("no answer");
    expect(await kept(1, range)).toEqual(busy);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("a failure that arrives late does not throw away a newer answer", async () => {
    let fail: (value: GoogleBusy) => void = () => undefined;
    const ask = vi.fn<(userId: number, range: Interval) => Promise<GoogleBusy>>();
    ask.mockReturnValueOnce(new Promise((resolve) => (fail = resolve))).mockResolvedValue(busy);
    const kept = keepingGoogle(ask);
    const old = kept(1, range);
    await vi.advanceTimersByTimeAsync(60_000);
    await kept(1, range);
    fail(failed);
    await old;
    await kept(1, range);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("keeps a limited number of people, the oldest question goes first", async () => {
    const ask = vi.fn(async () => busy);
    const kept = keepingGoogle(ask);
    for (let userId = 0; userId <= MAX_KEPT_ANSWERS; userId++) await kept(userId, range);
    ask.mockClear();
    await kept(MAX_KEPT_ANSWERS, range);
    await kept(1, range);
    expect(ask).not.toHaveBeenCalled();
    await kept(0, range);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
