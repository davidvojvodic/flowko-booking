// Flowko U27: the client hook reads hidesCalScreens from viewer.flowko.business.me. U40: for the owner of a team it is
// true as well, and it is true until the answer is there.
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useFlowkoHidesCalScreens } from "./useFlowkoHidesCalScreens";

const mockUseQuery = vi.fn();
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    viewer: { flowko: { business: { me: { useQuery: (...args: unknown[]) => mockUseQuery(...args) } } } },
  },
}));

describe("useFlowkoHidesCalScreens (U27)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is true for a non-owner member", () => {
    mockUseQuery.mockReturnValue({ data: { role: "WORKER", hidesCalScreens: true } });
    expect(renderHook(() => useFlowkoHidesCalScreens()).result.current).toBe(true);
  });

  it("is true for the owner of a team (U40)", () => {
    mockUseQuery.mockReturnValue({ data: { role: "OWNER", hidesCalScreens: true } });
    expect(renderHook(() => useFlowkoHidesCalScreens()).result.current).toBe(true);
  });

  it("is false for an owner who works alone", () => {
    mockUseQuery.mockReturnValue({ data: { role: "OWNER", hidesCalScreens: false } });
    expect(renderHook(() => useFlowkoHidesCalScreens()).result.current).toBe(false);
  });

  it("is false for a user in no business", () => {
    mockUseQuery.mockReturnValue({ data: null });
    expect(renderHook(() => useFlowkoHidesCalScreens()).result.current).toBe(false);
  });

  it("is true while loading, so nothing flashes up (U40)", () => {
    mockUseQuery.mockReturnValue({ data: undefined, isPending: true });
    expect(renderHook(() => useFlowkoHidesCalScreens()).result.current).toBe(true);
  });

  it("is false on an error without data", () => {
    mockUseQuery.mockReturnValue({ data: undefined, error: new Error("x") });
    expect(renderHook(() => useFlowkoHidesCalScreens()).result.current).toBe(false);
  });
});
