import { describe, expect, it } from "vitest";
import { isAlreadySaved, matchServices, onlyService, parseCustomerText, parseTimeText } from "./paperEntry";

// Flowko U32c: what one line of „Prepis iz zvezka“ means. The examples are the ones agreed for the screen.

describe("parseTimeText (U32c)", () => {
  it.each([
    ["930", "09:30"],
    ["0930", "09:30"],
    ["9.30", "09:30"],
    ["9:30", "09:30"],
    ["9,30", "09:30"], // the decimal key of a Slovene number pad
    ["9", "09:00"],
    ["09", "09:00"],
    ["14", "14:00"],
    ["1415", "14:15"],
    [" 9:30 ", "09:30"],
    ["0", "00:00"],
    ["23:59", "23:59"],
  ])("reads %j as %s", (text, time) => {
    expect(parseTimeText(text)).toBe(time);
  });

  it.each([
    "13.5",
    "24",
    "24:00",
    "9:75",
    "975",
    "",
    "  ",
    "9:3",
    "93000",
    "ob 9",
    "9h",
    "-9",
    "9.30.00",
  ])("refuses %j instead of guessing", (text) => {
    expect(parseTimeText(text)).toBeNull();
  });
});

describe("parseCustomerText (U32c)", () => {
  it.each([
    ["Ana Novak 041 123 456", { name: "Ana Novak", phone: "+38641123456", email: null }],
    ["Ana ana@example.com", { name: "Ana", phone: null, email: "ana@example.com" }],
    ["Ana", { name: "Ana", phone: null, email: null }],
    ["Ana 2", { name: "Ana 2", phone: null, email: null }],
    ["Ana 2 041 123 456", { name: "Ana 2", phone: "+38641123456", email: null }],
    ["  Žana   Šuštar,  041/123-456 ", { name: "Žana Šuštar", phone: "+38641123456", email: null }],
    ["041 123 456 Ana (mama)", { name: "Ana (mama)", phone: "+38641123456", email: null }],
    ["Ana +386 41 123 456", { name: "Ana", phone: "+38641123456", email: null }],
    ["Ana 00386 41 123 456", { name: "Ana", phone: "+38641123456", email: null }],
    ["Ana +43 664 1234567", { name: "Ana", phone: "+436641234567", email: null }],
    [
      "Ana 041123456 Ana.1990@Example.com",
      { name: "Ana", phone: "+38641123456", email: "ana.1990@example.com" },
    ],
    ["Ana (041 123 456)", { name: "Ana", phone: "+38641123456", email: null }],
    ["Ana [041 123 456]", { name: "Ana", phone: "+38641123456", email: null }],
    ["Ana (041) 123 456", { name: "Ana", phone: "+38641123456", email: null }],
    ["Ana 041.123.456.", { name: "Ana", phone: "+38641123456", email: null }],
    ["Ana N. 041 123 456.", { name: "Ana N.", phone: "+38641123456", email: null }],
    ["Ana (mama, 041 123 456)", { name: "Ana (mama)", phone: "+38641123456", email: null }],
    [
      "Ana (+386 41 123 456, ana@example.com)",
      { name: "Ana", phone: "+38641123456", email: "ana@example.com" },
    ],
    ["Ana (041 123 456", { name: "Ana", phone: "+38641123456", email: null }],
    ["Ana 041 123 456)", { name: "Ana", phone: "+38641123456", email: null }],
    ["Ana 2.", { name: "Ana 2.", phone: null, email: null }],
  ])("splits %j", (text, customer) => {
    expect(parseCustomerText(text)).toEqual({ ok: true, ...customer });
  });

  it.each([
    ["Ana 041 12", "bad_phone"],
    ["Ana 0", "bad_phone"],
    ["Ana 04", "bad_phone"],
    ["Ana (04", "bad_phone"],
    ["Ana +38", "bad_phone"],
    ["Ana 2 0", "bad_phone"],
    ["Ana 041", "bad_phone"],
    ["Ana 041 123 45", "bad_phone"],
    ["Ana 041 123 4567", "bad_phone"],
    ["Ana 041 123 456 031 222 333", "bad_phone"],
    ["Ana 041 123 456, 12345", "bad_phone"],
    ["Ana ana@example", "bad_customer"],
    ["Ana ana@", "bad_customer"],
    ["Ana a@example.com b@example.com", "bad_customer"],
    [`${"A".repeat(81)}`, "bad_customer"],
    ["041 123 456", "no_name"],
    ["ana@example.com", "no_name"],
    ["2", "no_name"],
    ["  ", "no_name"],
  ])("stops %j: %s", (text, problem) => {
    expect(parseCustomerText(text)).toMatchObject({ ok: false, problem });
  });

  it("still gives the typed name of a stopped line, for the search", () => {
    expect(parseCustomerText("Ana Novak 041 1")).toMatchObject({ ok: false, name: "Ana Novak" });
  });
});

describe("matchServices (U32c)", () => {
  const services = [
    { name: "Barvanje", workerMemberIds: [1, 2] },
    { name: "Moško striženje", workerMemberIds: [1, 2, 3] },
    { name: "Žensko striženje", workerMemberIds: [1, 2] },
    { name: "Striženje otrok", workerMemberIds: [2] },
    { name: "Fen", workerMemberIds: [3] },
  ];
  const names = (text: string, memberId = 2) => matchServices(text, services, memberId).map((s) => s.name);

  it("finds by a few letters, with or without č š ž and capitals", () => {
    expect(names("barv")).toEqual(["Barvanje"]);
    expect(names("zensko")).toEqual(["Žensko striženje"]);
    // „striŽENje“ has the letters too; the name that begins with them is the first one offered.
    expect(names("ŽEN")[0]).toBe("Žensko striženje");
  });

  it("a name that begins with the letters comes first, then the list's own order", () => {
    expect(names("strizenje")).toEqual(["Striženje otrok", "Moško striženje", "Žensko striženje"]);
  });

  it("the whole name comes before a longer one that begins with it", () => {
    const list = ["Feniranje", "Fen"].map((name) => ({ name, workerMemberIds: [1] }));
    expect(matchServices("fen", list, 1).map((s) => s.name)).toEqual(["Fen", "Feniranje"]);
    expect(matchServices("feni", list, 1).map((s) => s.name)).toEqual(["Feniranje"]);
  });

  it.each([
    ["barv", "Barvanje"],
    ["strizenje otrok", "Striženje otrok"],
    ["stri", undefined],
    ["xyz", undefined],
    ["  ", undefined],
  ])("%j left in the cell names one service or none: %s", (text, name) => {
    expect(onlyService(text, matchServices(text, services, 2))?.name).toBe(name);
  });

  it("a whole name is that service, also beside a longer one", () => {
    const list = ["Feniranje", "Fen"].map((name) => ({ name, workerMemberIds: [1] }));
    expect(onlyService("fen", matchServices("fen", list, 1))?.name).toBe("Fen");
  });

  it("every typed word must be in the name, in any order", () => {
    expect(names("stri mo")).toEqual(["Moško striženje"]);
    expect(names("barv moško")).toEqual([]);
  });

  it("offers only what this worker does; no text gives all of it", () => {
    expect(names("fen")).toEqual([]);
    expect(names("", 3)).toEqual(["Moško striženje", "Fen"]);
  });
});

describe("isAlreadySaved (U32c): is a line whose answer was lost on the day", () => {
  const onDay = {
    memberId: 2,
    status: "ACCEPTED",
    start: "2026-11-16T09:00:00.000Z",
    end: "2026-11-16T09:30:00.000Z",
    customer: { name: "Ana Novak", phone: "+38641123456", email: null },
  };
  const line = {
    workerMemberId: 2,
    start: "2026-11-16T09:00:00.000Z",
    end: "2026-11-16T09:30:00.000Z",
    customer: { name: "Ana Novak", phone: "+38641123456" },
  };
  const nameOnly = (name: string) => ({ name, phone: null, email: null });

  it("the same worker, start, end and customer: saved", () => {
    expect(isAlreadySaved([onDay], line)).toBe(true);
    expect(
      isAlreadySaved([{ ...onDay, customer: nameOnly("Ana") }], { ...line, customer: { name: "Ana" } })
    ).toBe(true);
    expect(isAlreadySaved([], line)).toBe(false);
  });

  it.each([
    ["another worker", { memberId: 3 }],
    ["another start", { start: "2026-11-16T08:45:00.000Z" }],
    ["another end", { end: "2026-11-16T09:45:00.000Z" }],
    ["a cancelled appointment", { status: "CANCELLED" }],
    ["another name", { customer: { ...onDay.customer, name: "Bor Novak" } }],
    ["another phone", { customer: { ...onDay.customer, phone: "+38641999999" } }],
    ["an e-mail the line does not have", { customer: { ...onDay.customer, email: "ana@example.com" } }],
  ])("%s: not saved", (_what, over) => {
    expect(isAlreadySaved([{ ...onDay, ...over }], line)).toBe(false);
  });

  it("two customers with a name only are told apart by the name", () => {
    expect(
      isAlreadySaved([{ ...onDay, customer: nameOnly("Ana") }], { ...line, customer: { name: "Bor" } })
    ).toBe(false);
  });
});
