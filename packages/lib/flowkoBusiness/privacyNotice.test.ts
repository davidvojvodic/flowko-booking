import { describe, expect, it } from "vitest";
import { PRIVACY_TEXT_MAX, privacyNoticeSchema, privacyParagraphs } from "./privacyNotice";

const answer = (notice: unknown) => {
  const parsed = privacyNoticeSchema.safeParse(notice);
  return parsed.success ? parsed.data : parsed.error.issues[0].message;
};
const link = (url: string) => answer({ kind: "link", url });
const text = (value: string) => answer({ kind: "text", text: value });

describe("the salon's privacy notice (U41)", () => {
  it("a link starts with https and is kept as it was typed", () => {
    expect(link("  https://salon-lina.si/zasebnost?a=1#b ")).toEqual({
      kind: "link",
      url: "https://salon-lina.si/zasebnost?a=1#b",
    });
    expect(link("HTTPS://Salon-Lina.si")).toEqual({ kind: "link", url: "https://Salon-Lina.si" });
    expect(link("https://frizerstvo-češnja.si/obvestilo")).toMatchObject({ kind: "link" });
  });

  it.each([
    "http://salon-lina.si",
    "salon-lina.si/zasebnost",
    "javascript:alert(1)",
    "https://",
    "https:salon-lina.si",
    "https://salon lina.si",
    "https://salon-lina.si/moje obvestilo",
    "https://salon-lina.si\nhttps://drugo.si",
    `https://salon-lina.si/${"a".repeat(2000)}`,
    "",
  ])("%j is no link", (url) => {
    expect(link(url)).toBe("privacy_link");
  });

  it("a text takes up to 20,000 characters and keeps its lines", () => {
    expect(text("  Prva vrstica\r\nDruga\r\r\nTretja \u0000\u0007<b>&\t\n")).toEqual({
      kind: "text",
      text: "Prva vrstica\nDruga\n\nTretja <b>&",
    });
    expect(text("š".repeat(PRIVACY_TEXT_MAX))).toMatchObject({ kind: "text" });
    expect(text("a".repeat(20_001))).toBe("privacy_text_length");
    expect(text(` ${"a".repeat(20_000)}\n\n`)).toMatchObject({ kind: "text" });
    expect(text(" \n ")).toBe("privacy_text_length");
  });

  it("is one or the other, nothing beside it", () => {
    expect(privacyNoticeSchema.safeParse({ kind: "link", url: "https://a.si", text: "b" }).success).toBe(
      false
    );
    expect(privacyNoticeSchema.safeParse({ kind: "page", url: "https://a.si" }).success).toBe(false);
  });

  it("the paragraphs are what empty lines divide; a single line break stays inside one", () => {
    expect(privacyParagraphs("Kdo smo\nSalon Lina\n\n \n\nKaj hranimo\n\nIme <b>in</b> telefon")).toEqual([
      "Kdo smo\nSalon Lina",
      "Kaj hranimo",
      "Ime <b>in</b> telefon",
    ]);
  });
});
