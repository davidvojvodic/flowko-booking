// Flowko U32b: the booking's „Who“ never shows a customer's placeholder address (a phone-only or a name-only customer).
import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { WhoSection } from "./BookingDetailsSheet";

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key, i18n: { language: "sl" } }),
}));
vi.mock("@calcom/trpc/react", () => ({ trpc: {} }));

const booking = (attendees: Array<{ name: string; email: string; phoneNumber: string | null }>) =>
  ({ user: null, eventType: null, attendees }) as unknown as ComponentProps<typeof WhoSection>["booking"];

describe("WhoSection (U32b)", () => {
  it("shows a real address, and a customer without one by name and phone", () => {
    const { container } = render(
      <WhoSection
        booking={booking([
          { name: "Ana", email: "ana@example.com", phoneNumber: null },
          { name: "Bor", email: "38641123456@sms.cal.com", phoneNumber: "+38641123456" },
          { name: "Cene", email: "x@flowko.invalid", phoneNumber: null },
        ])}
      />
    );
    for (const text of ["Ana", "ana@example.com", "Bor", "+38641123456", "Cene"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(container.innerHTML).not.toContain("sms.cal.com");
    expect(container.innerHTML).not.toContain("flowko.invalid");
  });
});
