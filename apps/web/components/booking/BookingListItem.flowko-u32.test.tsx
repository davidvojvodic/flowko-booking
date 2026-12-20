// Flowko U32b: the bookings list's copy action of a customer: a real e-mail, else the phone; for a customer with a name
// only there is nothing to copy, and the stored placeholder address never shows.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Attendee } from "./BookingListItem";

const copy = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key, i18n: { language: "sl" } }),
}));
vi.mock("@calcom/lib/hooks/useCopy", () => ({
  useCopy: () => ({ copyToClipboard: copy, isCopied: false }),
}));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: (...args: unknown[]) => toast(...args) }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({}),
    viewer: { loggedInViewerRouter: { markNoShow: { useMutation: () => ({ mutate: vi.fn() }) } } },
  },
}));

async function openMenu(over: Partial<Parameters<typeof Attendee>[0]>) {
  const props = {
    email: "ana@example.com",
    name: "Ana",
    phoneNumber: null,
    noShow: false,
    bookingUid: "u",
    isBookingInPast: false,
    ...over,
  } as Parameters<typeof Attendee>[0];
  render(<Attendee {...props} />);
  const user = userEvent.setup();
  await user.click(screen.getByTestId("guest"));
  return user;
}

describe("Attendee: what „Copy“ copies (U32b)", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  it("a real e-mail, also beside a phone", async () => {
    const user = await openMenu({ phoneNumber: "+38641123456" });
    await user.click(screen.getByText("copy"));
    expect(copy).toHaveBeenCalledWith("ana@example.com");
    expect(toast).toHaveBeenCalledWith("email_copied", "success");
  });

  it("the phone of a customer with a placeholder address", async () => {
    const user = await openMenu({ email: "38641123456@sms.cal.com", phoneNumber: "+38641123456" });
    await user.click(screen.getByText("copy"));
    expect(copy).toHaveBeenCalledWith("+38641123456");
    expect(toast).toHaveBeenCalledWith("phone_number_copied", "success");
  });

  it("is hidden for a customer with a name only", async () => {
    await openMenu({ email: "x@flowko.invalid", isBookingInPast: true });
    expect(screen.getByText("mark_as_no_show")).toBeInTheDocument();
    expect(screen.queryByText("copy")).toBeNull();
    expect(document.body.innerHTML).not.toContain("flowko.invalid");
  });

  it("a hidden host address is not copied", async () => {
    await openMenu({ hideOrganizerEmail: true, organizerEmail: "ana@example.com", isBookingInPast: true });
    expect(screen.queryByText("copy")).toBeNull();
  });
});
