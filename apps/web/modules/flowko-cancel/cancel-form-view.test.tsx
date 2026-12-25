// Flowko U41: „Odpoved termina“, cancelling without the e-mail, whole screen with a supplied request: three fields and one
// button, one answer whatever was found, what is missing said at its field, and the phone number when it cannot be done
// here.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localeT } from "../flowko-settings/settings.fixture";
import CancelFormView from "./cancel-form-view";

const mocks = vi.hoisted(() => ({ lang: "sl" as "sl" | "en", fetch: vi.fn() }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(mocks.lang), i18n: { language: mocks.lang } }),
}));

const salon = { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" as string | null };
const answers = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  mocks.lang = "sl";
  mocks.fetch.mockReset();
  mocks.fetch.mockResolvedValue(answers({ code: "received" }));
  vi.stubGlobal("fetch", mocks.fetch);
});

const show = (phone: string | null = salon.phone, privacyHref: string | null = null) =>
  render(<CancelFormView page={{ salon: { ...salon, phone }, privacyHref }} slug="salon-lina" />);
const field = (name: string) => screen.getByLabelText(name);
const fill = (name = "Eva Novak", email = "eva@example.com", when = "2027-01-15T13:00") => {
  fireEvent.change(field("Ime in priimek"), { target: { value: name } });
  fireEvent.change(field("E-pošta"), { target: { value: email } });
  fireEvent.change(field("Datum in ura termina"), { target: { value: when } });
};
const send = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Potrdi odpoved" }));
  });
};
const said = (element: Element) => element.textContent?.replace(/\s+/g, " ").trim();
const errorOf = (name: string) => {
  const input = field(name);
  const id = input.getAttribute("aria-describedby");
  return input.getAttribute("aria-invalid") === "true" && id
    ? document.getElementById(id)?.textContent
    : null;
};

describe("„Odpoved termina“ (U41)", () => {
  it("asks for the name, the e-mail and the time, and says what the button also means", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Salon Lina" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Odpoved termina" })).toBeVisible();
    expect(field("Ime in priimek")).toHaveAttribute("autocomplete", "name");
    expect(field("E-pošta")).toHaveAttribute("type", "email");
    expect(field("Datum in ura termina")).toHaveAttribute("type", "datetime-local");
    for (const input of Array.from(document.querySelectorAll("input")))
      expect(input).not.toHaveAttribute("placeholder");
    expect(screen.getByText("Odpoved velja tudi kot odstop od pogodbe.")).toBeVisible();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("sends the three fields and says that the answer comes by e-mail, with the phone number", async () => {
    show();
    fill(" Eva Novak ", " eva@example.com ");
    await send();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, request] = mocks.fetch.mock.calls[0];
    expect([url, request.method]).toEqual(["/api/flowko/odpoved", "POST"]);
    expect(JSON.parse(request.body)).toEqual({
      slug: "salon-lina",
      name: "Eva Novak",
      email: "eva@example.com",
      date: "2027-01-15",
      time: "13:00",
    });
    const answer = screen.getByTestId("flowko-cancel-received");
    expect(said(answer)).toBe(
      "Odpoved smo prejeli. Na vpisani e-poštni naslov prejmete sporočilo, ali je termin odpovedan. Če ga ne prejmete, pokličite 040 000 123."
    );
    expect(answer).toHaveFocus();
    expect(within(answer).getByRole("link", { name: "040 000 123" })).toHaveAttribute(
      "href",
      "tel:040000123"
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Eva|eva@/);
  });

  it("without a phone number the sentence about calling is gone", async () => {
    show(null);
    fill();
    await send();
    expect(said(screen.getByTestId("flowko-cancel-received"))).toBe(
      "Odpoved smo prejeli. Na vpisani e-poštni naslov prejmete sporočilo, ali je termin odpovedan."
    );
  });

  it("what is missing is said at its field, the first one takes the focus, and nothing is sent", async () => {
    show();
    await send();
    expect(errorOf("Ime in priimek")).toBe("Vpišite ime in priimek.");
    expect(errorOf("E-pošta")).toBe("Vpišite e-poštni naslov.");
    expect(errorOf("Datum in ura termina")).toBe("Vpišite datum in uro termina.");
    expect(field("Ime in priimek")).toHaveFocus();
    expect(mocks.fetch).not.toHaveBeenCalled();

    fill("Eva Novak", "eva@");
    expect(errorOf("Ime in priimek")).toBeNull();
    await send();
    expect(errorOf("E-pošta")).toBe("Preverite e-poštni naslov.");
    expect(errorOf("Datum in ura termina")).toBeNull();
    expect(field("E-pošta")).toHaveFocus();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("a year with two figures is a mistake in the date, not in the e-mail address", async () => {
    show();
    fill("Eva Novak", "eva@example.com");
    fireEvent.change(field("Datum in ura termina"), { target: { value: "0027-01-15T13:00" } });
    await send();
    expect(errorOf("Datum in ura termina")).toBe("Vpišite datum in uro termina.");
    expect(errorOf("E-pošta")).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("an address that only the server refuses is said at its field too", async () => {
    mocks.fetch.mockResolvedValue(answers({ code: "bad_request" }, 400));
    show();
    fill("Eva Novak", "eva@example.c0m");
    await send();
    expect(errorOf("E-pošta")).toBe("Preverite e-poštni naslov.");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the salon's privacy notice stands above the button and opens in a new tab; without one there is no link", () => {
    const { unmount } = show(null, "/salon-lina/zasebnost");
    const notice = screen.getByRole("link", { name: "Obvestilo o zasebnosti" });
    expect(notice).toHaveAttribute("href", "/salon-lina/zasebnost");
    expect(notice).toHaveAttribute("target", "_blank");
    expect(notice.className).toMatch(/\bmin-h-11(\s|$)/);
    const button = screen.getByRole("button", { name: "Potrdi odpoved" });
    expect(notice.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    show(null, null);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("a time that has gone by: nothing can be cancelled any more, the fields stay", async () => {
    mocks.fetch.mockResolvedValue(answers({ code: "past" }));
    show();
    fill();
    await send();
    expect(said(screen.getByRole("alert"))).toBe("Tega termina ni več mogoče odpovedati.");
    expect(field("Ime in priimek")).toHaveValue("Eva Novak");
  });

  it.each([
    ["above the limits", answers({ code: "too_many" }, 429)],
    ["without the page", answers({ code: "off" })],
  ])("%s the page gives the phone number", async (_name, response) => {
    mocks.fetch.mockResolvedValue(response);
    show();
    fill();
    await send();
    const alert = screen.getByRole("alert");
    expect(said(alert)).toBe("Odpoved prek spleta trenutno ni mogoča. Pokličite 040 000 123.");
    expect(within(alert).getByRole("link")).toHaveAttribute("href", "tel:040000123");
  });

  it("no connection or a server error: it can be sent again", async () => {
    mocks.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mocks.fetch.mockResolvedValueOnce(answers({ code: "server_error" }, 500));
    show();
    fill();
    for (let i = 0; i < 2; i += 1) {
      await send();
      expect(said(screen.getByRole("alert"))).toBe("Termina ni bilo mogoče odpovedati. Poskusite znova.");
    }
    await send();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("flowko-cancel-received")).toBeVisible();
  });

  it("a double tap sends once", async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocks.fetch.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    show();
    fill();
    await send();
    await send();
    await act(async () => finish(answers({ code: "received" })));
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("everything that can be tapped is at least 44 px high", () => {
    const { container } = show();
    const targets = Array.from(container.querySelectorAll("a, button, input"));
    expect(targets).toHaveLength(5); // the salon's number in the header too
    for (const target of targets) expect(target.className).toMatch(/\bmin-h-(11|12)(\s|$)/);
  });

  it("speaks English", () => {
    mocks.lang = "en";
    show();
    expect(screen.getByRole("heading", { level: 2, name: "Cancel an appointment" })).toBeVisible();
    expect(field("Date and time of the appointment")).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirm cancellation" })).toBeVisible();
  });
});
