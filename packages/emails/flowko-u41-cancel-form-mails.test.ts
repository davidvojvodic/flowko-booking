// Flowko U41: the two mails after the form without the e-mail found no visit, with the real translations and templates:
// who they come from and answer to, the same content in both bodies, and what was typed only in the salon's.
import { EMAIL_FROM_NAME } from "@calcom/lib/constants";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sendFlowkoCancelCheckEmail, sendFlowkoCancelNotFoundEmail } from "./email-manager";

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
const mail = () => ((globalThis.testEmails ?? []) as unknown as Mail[])[0];
const words = (body: string) =>
  body
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

beforeAll(() => {
  vi.stubEnv("INTEGRATION_TEST_MODE", "true");
});
afterAll(() => {
  vi.unstubAllEnvs();
});
beforeEach(() => {
  globalThis.testEmails = [];
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("the customer's receipt when no visit was found (U41)", () => {
  const args = {
    to: "someone@example.com",
    salon: { name: "Lina & Maja, d.o.o.", phone: "040 000 123" as string | null, email: "salon@example.com" },
    times: {
      date: "petek, 15. januar 2027",
      time: "13:00",
      sentDate: "14. januarja 2027",
      sentTime: "20:14",
    },
  };
  const SENTENCES =
    "Prejeli smo odpoved termina oziroma odstop od pogodbe: petek, 15. januar 2027, ob 13:00. Oddano 14. januarja 2027 ob 20:14. Termina s temi podatki nismo našli, zato ni odpovedan.";

  it("comes from the salon and answers to it, with the phone number in both bodies", async () => {
    await sendFlowkoCancelNotFoundEmail(args);
    expect(mail().to).toBe("someone@example.com");
    expect(mail().from).toMatch(/^"Lina & Maja, d\.o\.o\." </);
    expect(mail().replyTo).toBe("salon@example.com");
    expect(mail().subject).toBe("Termin ni odpovedan: Lina & Maja, d.o.o.");
    expect(mail().text).toBe(`${SENTENCES} Pokličite 040 000 123.`);
    expect(words(mail().html)).toContain(`${SENTENCES} Pokličite 040 000 123.`);
  });

  it("without a phone number and an e-mail of the salon it stops after what happened", async () => {
    await sendFlowkoCancelNotFoundEmail({ ...args, salon: { name: "Salon Lina", phone: null, email: null } });
    expect(mail().text).toBe(SENTENCES);
    expect(mail()).not.toHaveProperty("replyTo");
  });
});

describe("the salon's mail when no visit was found (U41)", () => {
  const args = {
    to: "salon@example.com",
    ownerFallback: false,
    name: "Eva <b>Novak</b> & Co",
    email: "someone@example.com",
    visit: "petek, 15. januar",
    date: "petek, 15. januar 2027",
    time: "13:00",
    dayUrl: "https://booking.example.com/koledar?view=day&date=2027-01-15",
  };
  const FALLBACK = "Obvestilo prejemate na naslov, s katerim se prijavljate";

  it("comes from the product, answers to the typed address and holds everything that was typed", async () => {
    await sendFlowkoCancelCheckEmail(args);
    const { to, from, replyTo, subject, html, text } = mail();
    expect([to, replyTo]).toEqual(["salon@example.com", "someone@example.com"]);
    expect(from.startsWith(`${EMAIL_FROM_NAME} <`)).toBe(true);
    expect(subject).toBe("Odpoved, preverite termin: petek, 15. januar, 13:00");
    for (const body of [text, words(html)]) {
      expect(body).toContain("Termina ni bilo mogoče zanesljivo določiti, zato ni odpovedan.");
      expect(body).toContain("E-pošta: someone@example.com");
      expect(body).toContain("Datum in ura termina: petek, 15. januar 2027, ob 13:00");
      expect(body).toContain("Odpri dan na koledarju");
      expect(body).not.toContain(FALLBACK);
    }
    expect(text).toContain("Ime in priimek: Eva <b>Novak</b> & Co");
    expect(html).toContain("Eva &lt;b&gt;Novak&lt;/b&gt; &amp; Co");
  });

  it("to the owner's login address it says why it came there", async () => {
    await sendFlowkoCancelCheckEmail({ ...args, ownerFallback: true });
    expect(mail().text).toContain(FALLBACK);
    expect(mail().html).toContain(FALLBACK);
  });
});
