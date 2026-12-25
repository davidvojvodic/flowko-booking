import { describe, expect, it } from "vitest";
import {
  durationText,
  groupServices,
  needsOwnVisit,
  type OnlineService,
  priceText,
  privacyParagraphs,
  visitOf,
} from "./online";

const NBSP = "\u00a0";
const service = (
  id: number,
  workerIds: number[],
  rest: Partial<Omit<OnlineService, "id" | "workerIds">> = {}
): OnlineService => ({
  id,
  workerIds,
  name: `S${id}`,
  category: null,
  minutes: 30,
  priceCents: 1000,
  ...rest,
});

// Maja 1, Petra 2, Nejc 3, Tina 5
const cut = service(10, [1, 2, 3], { name: "Striženje", category: "Lasje", minutes: 45, priceCents: 2500 });
const men = service(11, [1, 3], { name: "Moško striženje", category: "Lasje", priceCents: 1600 });
const color = service(12, [1, 2], { name: "Barvanje", category: "Lasje", minutes: 105, priceCents: 6000 });
const nails = service(13, [2], { name: "Manikura", category: "Nohti", minutes: 60, priceCents: 2800 });
const massage = service(14, [5], { name: "Masaža hrbta", category: "Masaža" });
const care = service(15, [2, 5], { name: "Nega obraza", minutes: 60, priceCents: null });
const all = [cut, men, color, nails, massage, care];

describe("needsOwnVisit: a service nobody does together with the choice", () => {
  const grey = (chosen: number[]) => all.filter((s) => needsOwnVisit(all, chosen, s.id)).map((s) => s.id);

  it("nothing chosen: every service can be chosen", () => {
    expect(grey([])).toEqual([]);
  });

  it("one person has to do all of them, not each pair somebody else", () => {
    expect(grey([10])).toEqual([14]); // Tina alone does massages, and Tina does not cut
    expect(grey([10, 12])).toEqual([14]); // left: Maja and Petra
    expect(grey([10, 11])).toEqual([13, 14, 15]); // left: Maja and Nejc
    expect(grey([13, 12])).toEqual([11, 14]); // left: Petra
  });

  it("a chosen service is never grey, so it can always be taken out", () => {
    expect(needsOwnVisit(all, [10, 14], 14)).toBe(false);
  });

  it("five services are the most for one visit", () => {
    const many = [1, 2, 3, 4, 5, 6].map((id) => service(id, [1]));
    expect(needsOwnVisit(many, [1, 2, 3, 4], 5)).toBe(false);
    expect(needsOwnVisit(many, [1, 2, 3, 4, 5], 6)).toBe(true);
    expect(needsOwnVisit(many, [1, 2, 3, 4, 5], 5)).toBe(false);
  });
});

describe("visitOf: the choice as one visit", () => {
  it("names in the salon's order, not in the order of tapping, with length and total", () => {
    expect(visitOf(all, [12, 10])).toEqual({
      services: [cut, color],
      minutes: 150,
      priceCents: 8500,
    });
  });

  it("no total as soon as one service has no price", () => {
    expect(visitOf(all, [10, 15])).toMatchObject({ minutes: 105, priceCents: null });
  });

  it("nothing chosen, or a service that is gone", () => {
    expect(visitOf(all, [])).toEqual({ services: [], minutes: 0, priceCents: null });
    expect(visitOf(all, [99])).toEqual({ services: [], minutes: 0, priceCents: null });
  });

  it("a free service has a price", () => {
    expect(visitOf([service(1, [1], { priceCents: 0 })], [1])).toMatchObject({ priceCents: 0 });
  });
});

describe("groupServices: the salon's categories in the salon's order", () => {
  it("each category once, where its first service stands; services without one come first, under no heading", () => {
    const late = service(16, [1], { category: "Lasje" });
    expect(groupServices([...all, late])).toEqual([
      { category: null, services: [care] },
      { category: "Lasje", services: [cut, men, color, late] },
      { category: "Nohti", services: [nails] },
      { category: "Masaža", services: [massage] },
    ]);
  });

  it("no services, no groups", () => {
    expect(groupServices([])).toEqual([]);
  });
});

describe("the texts of length and price", () => {
  it.each([
    [30, `30${NBSP}min`],
    [60, `1${NBSP}h`],
    [105, `1${NBSP}h 45${NBSP}min`],
    [180, `3${NBSP}h`],
  ])("%i minutes", (minutes, text) => {
    expect(durationText(minutes)).toBe(text);
  });

  it.each([
    [2500, `25${NBSP}€`],
    [2550, `25,50${NBSP}€`],
    [2505, `25,05${NBSP}€`],
    [125_000, `1.250${NBSP}€`],
    [0, `0${NBSP}€`],
  ])("%i cents: whole euros without decimals", (cents, text) => {
    expect(priceText(cents)).toBe(text);
  });
});

describe("the text of a privacy notice (U41)", () => {
  it("the paragraphs are what empty lines divide; a single line break stays inside one", () => {
    expect(privacyParagraphs("Kdo smo\nSalon Lina\n\n \n\nKaj hranimo\n\nIme <b>in</b> telefon")).toEqual([
      "Kdo smo\nSalon Lina",
      "Kaj hranimo",
      "Ime <b>in</b> telefon",
    ]);
  });
});
