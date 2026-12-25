/**
 * Flowko U42: the mail to the salon when a customer has moved a visit. Real translations and templates; only the database
 * and the mail transport are out (INTEGRATION_TEST_MODE collects the payloads in globalThis.testEmails).
 */
import { EMAIL_FROM_NAME } from "@calcom/lib/constants";
import { getTestEmails, resetTestEmails } from "@calcom/lib/testEmails";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sendFlowkoMoveNoticeEmail } from "./email-manager";
import type { FlowkoMoveNoticeMail } from "./templates/flowko-move-notice-email";

vi.mock("@calcom/prisma", () => ({ prisma: {} }));
vi.mock("@calcom/features/flags/features.repository", () => ({
  FeaturesRepository: class {
    checkIfFeatureIsEnabledGlobally = async () => false;
  },
}));
vi.mock("@calcom/features/flags/operations/check-if-user-has-feature.controller", () => ({
  checkIfUserHasFeatureController: vi.fn(async () => false),
}));

type Mail = { to: string; from: string; replyTo?: string; subject: string; html: string; text: string };

const NOTICE: FlowkoMoveNoticeMail = {
  to: "info@salon-lina.example",
  replyTo: "katja@example.com",
  customerName: "Katja Bizjak",
  customerPhone: "040 000 456",
  serviceNames: ["Striženje"],
  workerName: "Maja",
  from: { date: "2027-01-22", start: "13:00", end: "13:45" },
  now: { date: "2027-01-26", start: "10:00", end: "10:45" },
};

async function mailOf(over: Partial<FlowkoMoveNoticeMail> = {}, lang?: "sl" | "en"): Promise<Mail> {
  await sendFlowkoMoveNoticeEmail({ ...NOTICE, ...over }, lang);
  const [mail] = getTestEmails() as unknown as Mail[];
  return mail;
}
/** What a person reads in the HTML part, one paragraph a line. */
const read = (html: string) =>
  html
    .slice(html.indexOf("<body"))
    .replace(/<\/p>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
const written = (text: string) => text.split("\n").filter(Boolean);

beforeAll(() => {
  vi.stubEnv("INTEGRATION_TEST_MODE", "true");
  vi.stubEnv("NEXT_PUBLIC_WEBAPP_URL", "https://booking.example.com");
});
afterAll(() => {
  vi.unstubAllEnvs();
});
beforeEach(() => {
  resetTestEmails();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("the mail to the salon when a customer has moved a visit (U42)", () => {
  it("goes to the salon from the product's name, says from when to when in the subject; an answer goes to the customer", async () => {
    const mail = await mailOf();
    expect(mail.to).toBe("info@salon-lina.example");
    expect(mail.from.startsWith(`${EMAIL_FROM_NAME} <`)).toBe(true);
    expect(mail.replyTo).toBe("katja@example.com");
    expect(mail.subject).toBe("Stranka je prestavila termin: Katja Bizjak, 22. 1. 13:00 → 26. 1. 10:00");
  });

  it("says who, what, with whom, from when to when, that the calendar has it already, and nothing else", async () => {
    const mail = await mailOf();
    const lines = [
      "Stranka: Katja Bizjak",
      "Telefon: 040 000 456",
      "Storitve: Striženje",
      "Delavec: Maja",
      "Prejšnji termin: petek, 22. januar 2027, 13:00–13:45",
      "Novi termin: torek, 26. januar 2027, 10:00–10:45",
      "Termin je v koledarju že prestavljen.",
    ];
    expect(read(mail.html)).toEqual(lines);
    expect(written(mail.text)).toEqual(lines);
  });

  it("within one day too the subject has both days", async () => {
    const mail = await mailOf({ now: { date: "2027-01-22", start: "15:00", end: "15:45" } });
    expect(mail.subject).toBe("Stranka je prestavila termin: Katja Bizjak, 22. 1. 13:00 → 22. 1. 15:00");
  });

  it("a customer without a phone number or an e-mail: no empty line and nowhere to answer", async () => {
    const mail = await mailOf({ customerPhone: null, replyTo: null });
    expect(written(mail.text).slice(0, 2)).toEqual(["Stranka: Katja Bizjak", "Storitve: Striženje"]);
    expect(mail.html).not.toContain("Telefon");
    expect(mail).not.toHaveProperty("replyTo");
  });

  it("what the customer typed stays text: no markup, no link, and each sign once", async () => {
    const customerName = `Ana "Maja" & <a href="https://example.com">O'Brien</a>`;
    const { html, text, subject } = await mailOf({ customerName, serviceNames: ["Rez & fen", "Feniranje"] });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("&amp;amp;");
    expect(read(html)[0]).toBe(`Stranka: ${customerName}`);
    expect(text).toContain(`Stranka: ${customerName}`);
    expect(text).toContain("Storitve: Rez & fen, Feniranje");
    expect(subject).toContain(customerName);
  });

  it("is there in English too", async () => {
    const mail = await mailOf({}, "en");
    expect(mail.subject).toBe(
      "A customer has moved an appointment: Katja Bizjak, 22. 1. 13:00 → 26. 1. 10:00"
    );
    expect(written(mail.text).slice(-3)).toEqual([
      "Previous appointment: Friday 22 January 2027, 13:00–13:45",
      "New appointment: Tuesday 26 January 2027, 10:00–10:45",
      "The appointment has already been moved in the calendar.",
    ]);
  });
});
