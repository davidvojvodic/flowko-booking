// Flowko U41: the exact fields of a booking from the page, and the rule for the customer's name (it stands in the
// visit's title, in mails and in the calendar of the worker).
import { describe, expect, it } from "vitest";
import { onlineNameProblem, onlineSaveSchema } from "./onlineRequests";

const save = {
  slug: "salon-lina",
  serviceIds: [3, 1],
  workerId: null,
  start: "2027-02-11T08:00:00.000Z",
  minutes: 60,
  priceCents: 4500,
  formKey: "0c6f6f0e-6a0e-4c0b-9d0e-3f0a7c1b2d3e",
  name: "Marija Novak",
  phone: "040 111 222",
  email: "marija@example.com",
  website: "",
};
const accepts = (over: Record<string, unknown>) => onlineSaveSchema.safeParse({ ...save, ...over }).success;

describe("the request of a booking (U41)", () => {
  it("takes what the form sends", () => {
    expect(onlineSaveSchema.parse(save)).toEqual(save);
    expect(accepts({ workerId: 7, priceCents: null })).toBe(true);
    // The hidden field arrives, so that the answer can be the same as for any other refusal.
    expect(accepts({ website: "https://example.com" })).toBe(true);
  });

  it.each([
    ["a field nobody asked for", { note: "prosim zjutraj" }],
    ["a start that is no moment", { start: "2027-02-11 09:00" }],
    ["a start with another offset", { start: "2027-02-11T09:00:00+01:00" }],
    ["no length", { minutes: undefined }],
    ["a price that is no whole cent", { priceCents: 45.5 }],
    ["a form key of another shape", { formKey: "1" }],
    ["no phone", { phone: " " }],
    ["no e-mail", { email: "" }],
    ["no e-mail address", { email: "marija" }],
    ["a name of 81 characters", { name: "a".repeat(81) }],
  ])("refuses %s", (_name, over) => {
    expect(accepts(over)).toBe(false);
  });
});

describe("the customer's name", () => {
  it.each([
    "Marija Novak",
    "Žana Črnič",
    "J. Novak",
    "J.Novak",
    "dr. Ana Kos",
    "dr.Ana Kos",
    "Ana-Marija O'Neil",
    "a".repeat(80),
  ])("%s is a name", (name) => expect(onlineNameProblem(name)).toBeNull());

  it.each([
    "https://example.com",
    "Ana http://x",
    "www.example",
    "example.com",
    "Oglejte si example.com zdaj",
    "Ana example.si/akcija",
    "x.co/abc",
    "EXAMPLE.COM",
  ])("%s holds a web address", (name) => expect(onlineNameProblem(name)).toBe("address"));

  it("empty, too long and control characters as for every other name", () => {
    expect(onlineNameProblem("  ")).toBe("length");
    expect(onlineNameProblem("a".repeat(81))).toBe("length");
    expect(onlineNameProblem("Ana\nBcc: x")).toBe("characters");
  });
});
