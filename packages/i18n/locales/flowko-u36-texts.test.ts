import { describe, expect, it } from "vitest";

import sl from "./sl/common.json";

// Flowko U36 (David, 2026-12-24): „števka“ is not a word for our screens; it is „številka“ or „telefonska številka“.
const texts = Object.entries(sl as Record<string, string>).filter(([key]) => key.startsWith("flowko_"));

describe("Flowko texts", () => {
  it("never say „števka“", () => {
    expect(texts.length).toBeGreaterThan(400);
    expect(texts.filter(([, text]) => /števk/i.test(text))).toEqual([]);
  });
});
