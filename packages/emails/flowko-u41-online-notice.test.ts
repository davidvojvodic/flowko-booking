/**
 * Flowko U41: the mail to the salon for a visit a customer booked on the page. Real translations and templates; only the
 * database and the mail transport are out (INTEGRATION_TEST_MODE collects the payloads in globalThis.testEmails).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { EMAIL_FROM_NAME } from "@calcom/lib/constants";
import { getTestEmails, resetTestEmails } from "@calcom/lib/testEmails";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sendFlowkoOnlineNoticeEmail } from "./email-manager";
import type { FlowkoOnlineNoticeMail } from "./templates/flowko-online-notice-email";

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

const locale = (lang: string): Record<string, string> =>
  JSON.parse(readFileSync(path.join(__dirname, `../i18n/locales/${lang}/common.json`), "utf8"));

const NOTICE: FlowkoOnlineNoticeMail = {
  to: "info@salon-lina.example",
  replyTo: "katja@example.com",
  customerName: "Katja Bizjak",
  customerPhone: "040 000 456",
  serviceNames: ["Striženje"],
  workerName: "Maja",
  day: "petek, 15. januar",
  date: "petek, 15. januar 2027",
  start: "13:00",
  end: "13:45",
};

async function mailOf(over: Partial<FlowkoOnlineNoticeMail> = {}, lang?: "sl" | "en"): Promise<Mail> {
  await sendFlowkoOnlineNoticeEmail({ ...NOTICE, ...over }, lang);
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

describe("the mail to the salon for a new online visit (U41)", () => {
  it("goes to the salon from the product's name; an answer goes to the customer", async () => {
    const mail = await mailOf();
    expect(mail.to).toBe("info@salon-lina.example");
    expect(mail.from.startsWith(`${EMAIL_FROM_NAME} <`)).toBe(true);
    expect(mail.replyTo).toBe("katja@example.com");
    expect(mail.subject).toBe("Nova spletna rezervacija: Striženje, petek, 15. januar, 13:00");
  });

  it("says who, what, with whom and when, that it is in the calendar already, and nothing else", async () => {
    const mail = await mailOf();
    const lines = [
      "Stranka: Katja Bizjak",
      "Telefon: 040 000 456",
      "Storitve: Striženje",
      "Izvajalec: Maja",
      "Termin: petek, 15. januar 2027, 13:00–13:45",
      "Termin je že v koledarju.",
    ];
    expect(read(mail.html)).toEqual(lines);
    expect(mail.text.split("\n").filter(Boolean)).toEqual(lines);
  });

  it("names all services", async () => {
    const mail = await mailOf({ serviceNames: ["Striženje", "Feniranje"] });
    expect(mail.subject).toBe("Nova spletna rezervacija: Striženje, Feniranje, petek, 15. januar, 13:00");
    expect(mail.text).toContain("Storitve: Striženje, Feniranje");
  });

  it("what the customer typed stays text: no markup, no link, and each sign once", async () => {
    const customerName = `Ana "Maja" & <a href="https://example.com">O'Brien</a>`;
    const { html, text, subject } = await mailOf({ customerName, serviceNames: ["Rez & fen"] });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("&amp;amp;");
    expect(read(html)[0]).toBe(`Stranka: ${customerName}`);
    expect(text).toContain(`Stranka: ${customerName}`);
    expect(subject).toContain("Rez & fen");
  });

  it("the texts are the approved ones, and each one is in English too", async () => {
    const [sl, en] = [locale("sl"), locale("en")];
    expect(sl.flowko_mail_online_new_subject).toBe(
      "Nova spletna rezervacija: {{services}}, {{date}}, {{time}}"
    );
    expect(sl.flowko_mail_online_new_worker).toBe("Izvajalec");
    expect(sl.flowko_mail_online_new_in_calendar).toBe("Termin je že v koledarju.");
    expect((await mailOf({}, "en")).text).toContain(en.flowko_mail_online_new_in_calendar);
    expect(en.flowko_mail_online_new_subject).toMatch(
      /^New online booking: {{services}}, {{date}}, {{time}}$/
    );
    expect(en.flowko_mail_online_new_worker).toBeTruthy();
  });
});
