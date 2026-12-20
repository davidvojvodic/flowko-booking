// Flowko U32c: „Prepis iz zvezka“ from the keyboard: a whole line, the lists below the cells, what stops a line, and
// the read-only day beside the table; then a page of lines: what each line and the counter say while they are saved in
// the background. What each text means is tested in paperEntry.test.ts, the queue's rules in usePaperQueue.test.tsx.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeskBooking, DeskView } from "@calcom/features/flowkoBusiness/desk";

import { PaperEntry } from "./PaperEntry";
import { ANA, BOR, CENE, DATE, NOW, at, booking, deskView, iso, iv, localeT } from "./desk.fixture";
import { actorState, deskTrpc, resetDeskTrpc, trpcError } from "./desk.testDoubles";
import { useDeskWrites } from "./useDeskWrites";
import { usePaperQueue } from "./usePaperQueue";

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT("sl"), i18n: { language: "sl" } }),
}));
vi.mock("@calcom/trpc/react", async () => (await import("./desk.testDoubles")).trpcModule);
const toast = vi.fn();
vi.mock("@calcom/ui/components/toast", () => ({ showToast: (...args: unknown[]) => toast(...args) }));

const refetch = vi.fn().mockResolvedValue(undefined);
const invalidate = vi.fn().mockResolvedValue(undefined);
const readDay = vi.fn<() => Promise<DeskBooking[] | null>>();

function Harness(props: {
  view: DeskView;
  date: string;
  memberId: number;
  today: string;
  onDone: () => void;
}) {
  const [memberId, setMemberId] = useState(props.memberId);
  const writes = useDeskWrites({ actor: actorState(), refetch, invalidate });
  const workers = props.view.days[0].columns.filter((c) => !c.locked);
  const column = workers.find((c) => c.memberId === memberId);
  const queue = usePaperQueue({
    page: column ? { date: props.date, column } : null,
    create: writes.create,
    readDay,
    refresh: invalidate,
  });
  return (
    <PaperEntry
      view={props.view}
      receivedAt={NOW.getTime()}
      today={props.today}
      workers={workers}
      queue={queue}
      onWorkerChange={setMemberId}
      onDone={props.onDone}
    />
  );
}

function open(over: { view?: DeskView; date?: string; memberId?: number; today?: string } = {}) {
  const onDone = vi.fn();
  render(
    <Harness
      view={over.view ?? deskView()}
      date={over.date ?? DATE}
      memberId={over.memberId ?? ANA}
      today={over.today ?? DATE}
      onDone={onDone}
    />
  );
  return { onDone, user: userEvent.setup() };
}

const line = (n: number) => screen.getByTestId(`paper-line-${n}`);
const time = (n = 1) => screen.getByLabelText(`Čas, ${n}. vrstica`) as HTMLInputElement;
const service = (n = 1) =>
  screen.getByRole("combobox", { name: `Storitve, ${n}. vrstica` }) as HTMLInputElement;
const customer = (n = 1) =>
  screen.getByRole("combobox", { name: `Stranka, ${n}. vrstica` }) as HTMLInputElement;
const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

describe("PaperEntry (U32c)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDeskTrpc();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    deskTrpc.create.mockResolvedValue({ status: "created", bookingId: 7, uid: "u" });
    readDay.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("a whole line without a mouse: saved as copied, „Shranjeno“, and the next line is ready to type in", async () => {
    const { user } = open();
    expect(time()).toHaveFocus();
    await user.keyboard("1045{Tab}mosko{Tab}Ana Novak 041 123 456");
    expect(within(line(1)).getByText("Moško striženje")).toBeInTheDocument();
    expect(within(line(1)).getByText("+38641123456")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(deskTrpc.create).toHaveBeenCalledTimes(1);
    expect(deskTrpc.create).toHaveBeenCalledWith({
      workerMemberId: ANA,
      serviceIds: [2],
      start: iso("10:45"),
      customer: { name: "Ana Novak", phone: "+38641123456", email: null },
      confirmOverride: false,
      actorMemberId: 1,
      copied: true,
    });
    expect(time(2)).toHaveFocus();
    expect(time(2).value).toBe("");
    const state = await within(line(1)).findByText("Shranjeno");
    expect(state.closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
    expect(within(line(1)).queryByRole("textbox")).toBeNull();
    expect(within(line(1)).getByText("10:45")).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("a name alone shows „Brez kontakta“ before saving and is sent as noContact", async () => {
    const { user } = open();
    await user.keyboard("9{Tab}fen{Tab}Ana");
    expect(within(line(1)).getByText("Brez kontakta")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(deskTrpc.create.mock.calls[0][0]).toMatchObject({
      start: iso("09:00"),
      customer: { name: "Ana", noContact: true },
    });
    expect(deskTrpc.create.mock.calls[0][0].customer).not.toHaveProperty("phone");
  });

  it("the time shows as it was understood when the cell is left", async () => {
    const { user } = open();
    await user.keyboard("930{Tab}");
    expect(time().value).toBe("09:30");
  });

  it.each([
    ["13.5{Tab}mosko{Tab}Ana{Enter}", time, "Vpišite čas, na primer 9:30."],
    ["9{Tab}xyz{Tab}Ana{Enter}", service, "Izberite storitev s seznama."],
    ["9{Tab}{Tab}Ana{Enter}", service, "Izberite storitev s seznama."],
    ["930{Enter}", service, "Izberite storitev s seznama."],
    ["9{Tab}mosko{Tab}Ana 041 12{Enter}", customer, "Telefonska številka ni popolna."],
    ["9{Tab}mosko{Tab}041 123 456{Enter}", customer, "Vpišite ime stranke."],
    [
      "9{Tab}mosko{Tab}Ana ana@example{Enter}",
      customer,
      "Preverite podatke stranke: ime ter veljavna telefonska številka ali e-pošta.",
    ],
  ])("Enter with a mistake focuses the wrong cell, says why and sends nothing: %s", async (keys, cell, text) => {
    const { user } = open();
    await user.keyboard(keys);
    expect(deskTrpc.create).not.toHaveBeenCalled();
    expect(cell()).toHaveFocus();
    expect(cell()).toHaveAttribute("aria-invalid", "true");
    expect(cell()).toHaveAccessibleDescription(expect.stringContaining(text));
    expect(screen.getByRole("alert").textContent).toBe(text);
    await user.keyboard("1");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("services: only this worker's, arrows and Enter choose, „+“ adds another, Backspace takes one back", async () => {
    const { user } = open({ memberId: BOR });
    await user.keyboard("13:30{Tab}");
    expect(service()).toHaveAttribute("aria-expanded", "true");
    expect(options()).toEqual(["Moško striženje", "Fen"]);
    await user.keyboard("{ArrowDown}{ArrowDown}");
    const active = screen.getByRole("option", { name: "Fen" });
    expect(active).toHaveAttribute("aria-selected", "true");
    expect(service()).toHaveAttribute("aria-activedescendant", active.id);
    await user.keyboard("{Enter}");
    expect(deskTrpc.create).not.toHaveBeenCalled();
    expect(service()).toHaveFocus();
    expect(service()).toHaveAttribute("aria-expanded", "false");
    await user.keyboard("striz+");
    expect(options()).toEqual([]);
    expect(service()).toHaveAccessibleDescription(expect.stringContaining("Moško striženje"));
    await user.keyboard("{Backspace}str{Tab}Ana{Enter}");
    expect(deskTrpc.create.mock.calls[0][0]).toMatchObject({ workerMemberId: BOR, serviceIds: [3, 2] });
  });

  it("at most five services", async () => {
    deskTrpc.servicesQuery.mockReturnValue({
      data: [1, 2, 3, 4, 5, 6].map((id) => ({
        id,
        name: `Storitev ${id}`,
        category: null,
        steps: [{ kind: "busy", minutes: 10 }],
        totalMinutes: 10,
        priceCents: null,
        workerMemberIds: [ANA],
      })),
      error: null,
      refetch: vi.fn(),
    });
    const { user } = open();
    await user.keyboard("9{Tab}1+2+3+4+5+6{Tab}{Shift>}{Tab}{/Shift}");
    expect(options()).toEqual([]);
    await user.keyboard("{Backspace}");
    expect(service().value).toBe("");
    await user.tab();
    await user.keyboard("Ana{Enter}");
    expect(deskTrpc.create.mock.calls[0][0].serviceIds).toEqual([1, 2, 3, 4, 5]);
  });

  it("earlier customers are offered below the cell, but the typed name is what is saved", async () => {
    deskTrpc.customersQuery.mockImplementation((input: { query: string }) => ({
      data: input.query === "Ana" ? [{ name: "Ana Zupan", phone: "+38631222333", email: null }] : [],
    }));
    const { user } = open();
    await user.keyboard("9{Tab}mosko{Tab}Ana");
    const option = await screen.findByRole("option", { name: /Ana Zupan/ });
    expect(option.textContent).toContain("+38631222333");
    expect(option).toHaveAttribute("aria-selected", "false");
    await user.keyboard("{Enter}");
    expect(deskTrpc.create.mock.calls[0][0].customer).toEqual({ name: "Ana", noContact: true });
  });

  it("a chosen earlier customer fills the cell and can be read before it is saved", async () => {
    deskTrpc.customersQuery.mockImplementation((_input: unknown, opts: { enabled: boolean }) => ({
      data: opts.enabled
        ? [{ name: "Ana Zupan", phone: "+38631222333", email: "ana@example.com" }]
        : undefined,
    }));
    const { user } = open();
    await user.keyboard("9{Tab}mosko{Tab}Ana");
    await screen.findByRole("option", { name: /Ana Zupan/ });
    await user.keyboard("{ArrowDown}{Enter}");
    expect(deskTrpc.create).not.toHaveBeenCalled();
    expect(customer().value).toBe("Ana Zupan +38631222333 ana@example.com");
    await user.keyboard("{Enter}");
    expect(deskTrpc.create.mock.calls[0][0].customer).toEqual({
      name: "Ana Zupan",
      phone: "+38631222333",
      email: "ana@example.com",
    });
  });

  it("an overlap marks its own line with the reason; Enter goes on in the next line and never confirms it", async () => {
    const problems = [{ kind: "overlaps_booking", step: 0, with: iv("10:00", "10:45") }];
    deskTrpc.create.mockResolvedValue({ status: "needs_confirm", problems, googleUnavailable: false });
    const { user } = open();
    await user.keyboard("1030{Tab}mosko{Tab}Jan{Enter}");
    expect(
      await within(line(1)).findByText("Moško striženje: prekriva se s terminom 10:00–10:45.")
    ).toBeInTheDocument();
    expect(time(2)).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(deskTrpc.create).toHaveBeenCalledTimes(1);

    deskTrpc.create.mockResolvedValue({ status: "created", bookingId: 8, uid: "u" });
    await user.click(within(line(1)).getByRole("button", { name: "Vseeno shrani" }));
    expect(deskTrpc.create).toHaveBeenCalledTimes(2);
    expect(deskTrpc.create.mock.calls[1][0]).toMatchObject({ confirmOverride: true, copied: true });
    expect(await within(line(1)).findByText("Shranjeno")).toBeInTheDocument();
    expect(time(2)).toHaveFocus();
  });

  it("leaving the time cell of a marked line does not take its „Vseeno shrani“ away", async () => {
    deskTrpc.create.mockResolvedValue({
      status: "needs_confirm",
      problems: [{ kind: "outside_shift", step: 0 }],
      googleUnavailable: false,
    });
    const { user } = open();
    await user.keyboard("9{Tab}mosko{Tab}Jan");
    await user.clear(time(1));
    await user.type(time(1), "1030{Enter}");
    const save = await within(line(1)).findByRole("button", { name: "Vseeno shrani" });
    await user.click(time(1));
    await user.click(save);
    expect(deskTrpc.create).toHaveBeenCalledTimes(2);
    expect(deskTrpc.create.mock.calls[1][0]).toMatchObject({ confirmOverride: true, start: iso("10:30") });
  });

  it("a refused line says „Ni shranjeno“ and why, can be corrected, or removed", async () => {
    deskTrpc.create.mockRejectedValueOnce(trpcError("duplicate_time"));
    const { user } = open();
    await user.keyboard("10{Tab}mosko{Tab}Jan{Enter}");
    expect(
      await within(line(1)).findByText("Ni shranjeno. Ob tem času je že shranjen enako dolg termin.")
    ).toBeInTheDocument();
    await user.clear(time(1));
    await user.type(time(1), "11{Enter}");
    expect(deskTrpc.create.mock.calls[1][0]).toMatchObject({
      start: iso("11:00"),
      customer: { name: "Jan" },
    });
    expect(await within(line(1)).findByText("Shranjeno")).toBeInTheDocument();

    deskTrpc.create.mockRejectedValueOnce(trpcError("in_past"));
    await user.keyboard("8{Tab}mosko{Tab}Bor{Enter}");
    await within(line(2)).findByText("Ni shranjeno. Termin je v preteklosti. Izberite poznejši čas.");
    await user.click(within(line(2)).getByRole("button", { name: "Odstrani vrstico" }));
    expect(screen.queryByTestId("paper-line-3")).toBeNull();
    expect(time(2)).toHaveFocus();
  });

  it("beside the table is this worker's day only, and it takes no taps", () => {
    open();
    expect(screen.getAllByTestId(/^desk-column-header-/).map((h) => h.textContent)).toEqual(["Ana"]);
    expect(screen.getByTestId(`desk-column-${ANA}`)).not.toHaveAttribute("data-tap");
    within(screen.getByTestId("desk-booking-101"))
      .getAllByRole("button")
      .forEach((b) => expect(b).toBeDisabled());
  });

  it("choosing another worker changes the day and the services offered, and starts a new table", async () => {
    const { user } = open();
    await user.keyboard("9{Tab}mosko{Tab}Jan{Enter}");
    await within(line(1)).findByText("Shranjeno");
    await user.click(screen.getByRole("radio", { name: "Bor" }));
    expect(screen.getAllByTestId(/^desk-column-header-/).map((h) => h.textContent)).toEqual(["Bor"]);
    expect(time().value).toBe("");
    expect(screen.queryByTestId("paper-line-2")).toBeNull();
    await user.click(service());
    expect(options()).toEqual(["Moško striženje", "Fen"]);
  });

  it("a worker without a service says so", () => {
    open({ memberId: CENE });
    expect(screen.getByText("Tej osebi ni dodeljena nobena storitev.")).toBeInTheDocument();
  });

  it("a past date shows the existing message and no lines", () => {
    open({ today: "2026-11-17" });
    expect(screen.getByText("Termin je v preteklosti. Izberite poznejši čas.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByTestId(`desk-column-${ANA}`)).toBeInTheDocument();
  });

  it("no shift that day, or absent all day: one note above the table; with a shift none", () => {
    const note = "Ana ta dan ni v izmeni. Najprej uredite urnik, sicer bo opozorilo pri vsakem terminu.";
    const withAna = (over: object) => {
      const view = deskView();
      view.days[0].columns = view.days[0].columns.map((c) => (c.memberId === ANA ? { ...c, ...over } : c));
      return view;
    };
    open();
    expect(screen.queryByText(note)).toBeNull();
    cleanup();
    open({ view: withAna({ shifts: [] }) });
    expect(screen.getAllByText(note)).toHaveLength(1);
    expect(screen.getByRole("table")).toBeInTheDocument();
    cleanup();
    open({ view: withAna({ timeOff: [{ start: at("00:00"), end: at("24:00") }] }) });
    expect(screen.getAllByText(note)).toHaveLength(1);
  });

  it("services that did not load say so with a retry", () => {
    const retry = vi.fn();
    deskTrpc.servicesQuery.mockReturnValue({ data: undefined, error: new Error("x"), refetch: retry });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Poskusi znova" }));
    expect(retry).toHaveBeenCalled();
  });

  describe("a page of lines", () => {
    const progress = () => screen.getByTestId("paper-progress").textContent;
    /** `create` answers in the test's order. */
    const answers: Array<{ resolve: (value: unknown) => void; reject: (error: unknown) => void }> = [];
    const saved = { status: "created", bookingId: 8, uid: "u" };
    beforeEach(() => {
      answers.length = 0;
      deskTrpc.create.mockImplementation(
        () => new Promise((resolve, reject) => answers.push({ resolve, reject }))
      );
    });

    it("typing goes on while lines are saved; the counter and each line's own state follow", async () => {
      const { user } = open();
      expect(progress()).toBe("Shranjeno: 0 · Odprto: 0");
      await user.keyboard("9{Tab}mosko{Tab}Ana{Enter}10{Tab}mosko{Tab}Bor{Enter}11{Tab}mos");
      expect(deskTrpc.create).toHaveBeenCalledTimes(1);
      expect(within(line(1)).getByText("Shranjujem …")).toBeInTheDocument();
      expect(within(line(2)).getByText("Shranjujem …")).toBeInTheDocument();
      expect(within(line(2)).queryByRole("button")).toBeNull();
      expect(progress()).toBe("Shranjeno: 0 · Odprto: 3");

      answers[0].resolve(saved);
      const first = await within(line(1)).findByText("Shranjeno");
      // Read out with the line's number, so two „Shranjeno“ can be told apart.
      expect(first.closest("[aria-live]")?.textContent).toBe("1. vrstica: Shranjeno");
      expect(first.closest("[aria-live]")).toHaveAttribute("aria-atomic", "true");
      expect(progress()).toBe("Shranjeno: 1 · Odprto: 2");
      // The answer took neither the focus nor the typed letters.
      expect(service(3)).toHaveFocus();
      expect(service(3).value).toBe("mos");

      await waitFor(() => expect(deskTrpc.create).toHaveBeenCalledTimes(2));
      expect(deskTrpc.create.mock.calls[1][0]).toMatchObject({
        start: iso("10:00"),
        customer: { name: "Bor" },
      });
      answers[1].resolve(saved);
      await within(line(2)).findByText("Shranjeno");
      expect(progress()).toBe("Shranjeno: 2 · Odprto: 1");
      await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
    });

    it("a lost answer: „Ni shranjeno“ with „Poskusi znova“, not editable; the retry sends the same line", async () => {
      const { user } = open();
      await user.keyboard("11{Tab}mosko{Tab}Ana 041 123 456{Enter}");
      answers[0].reject(new Error("Failed to fetch"));
      await within(line(1)).findByText("Ni shranjeno. Nekaj je šlo narobe.");
      expect(within(line(1)).queryByRole("textbox")).toBeNull();
      expect(within(line(1)).queryByRole("combobox")).toBeNull();
      expect(within(line(1)).getByText("+38641123456")).toBeInTheDocument();
      expect(within(line(1)).getByRole("button", { name: "Odstrani vrstico" })).toBeInTheDocument();
      await user.click(within(line(1)).getByRole("button", { name: "Poskusi znova" }));
      await waitFor(() => expect(deskTrpc.create).toHaveBeenCalledTimes(2));
      expect(deskTrpc.create.mock.calls[1]).toEqual(deskTrpc.create.mock.calls[0]);
      expect(time(2)).toHaveFocus();
      answers[1].resolve(saved);
      expect(await within(line(1)).findByText("Shranjeno")).toBeInTheDocument();
    });

    it("a lost answer, but the appointment is on the day (with the end of both services): „Shranjeno“", async () => {
      const { user } = open();
      await user.keyboard("11{Tab}mosko+fen{Tab}Ana 041 123 456{Enter}");
      readDay.mockResolvedValue([
        booking({
          bookingId: 900,
          memberId: ANA,
          end: iso("11:50"),
          customer: { name: "Ana", phone: "+38641123456", email: null },
        }),
      ]);
      answers[0].reject(new Error("Failed to fetch"));
      expect(await within(line(1)).findByText("Shranjeno")).toBeInTheDocument();
      expect(deskTrpc.create).toHaveBeenCalledTimes(1);
    });

    it("too many requests: the line stays as typed and can be sent again", async () => {
      const { user } = open();
      await user.keyboard("11{Tab}mosko{Tab}Ana{Enter}");
      answers[0].reject(trpcError("Rate limit exceeded.", "TOO_MANY_REQUESTS"));
      await within(line(1)).findByText("Ni shranjeno. Preveč zahtev. Poskusite znova čez trenutek.");
      expect(customer(1).value).toBe("Ana");
      await user.click(within(line(1)).getByRole("button", { name: "Poskusi znova" }));
      expect(deskTrpc.create).toHaveBeenCalledTimes(2);
    });

    it("a line the server refused for what it says has no „Poskusi znova“", async () => {
      const { user } = open();
      await user.keyboard("11{Tab}mosko{Tab}Ana{Enter}");
      answers[0].reject(trpcError("in_past"));
      await within(line(1)).findByText(/^Ni shranjeno\./);
      expect(within(line(1)).queryByRole("button", { name: "Poskusi znova" })).toBeNull();
    });
  });

  it("„Končaj“ ends the copying", async () => {
    const { user, onDone } = open();
    await user.click(screen.getByRole("button", { name: "Končaj" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });
});
