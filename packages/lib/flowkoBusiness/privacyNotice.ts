// Flowko U41: the salon's own privacy notice on the booking page, a link to it or its text. The form of the settings
// checks it with the same schema as the save. Each refusal is one code. Pure and client-safe.
import { z } from "zod";

/** The database holds the same two limits (migration 20261225180000). */
export const PRIVACY_TEXT_MAX = 20_000;
const PRIVACY_URL_MAX = 2_000;

/** The scheme is written in small letters, as the database asks; the rest stays as the owner typed it. */
const cleanUrl = (value: string) => value.trim().replace(/^https:/i, "https:");
function isHttpsUrl(value: string): boolean {
  if (!/^https:\/\/\S+$/.test(value) || value.length > PRIVACY_URL_MAX) return false;
  try {
    return new URL(value).hostname !== "";
  } catch {
    return false;
  }
}

/** One kind of line break, and no other control characters than tabs: a pasted text can bring both. */
const cleanText = (value: string) =>
  value
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this takes out
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    .trim();

export const privacyNoticeSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("link"),
      url: z.string().transform(cleanUrl).refine(isHttpsUrl, { message: "privacy_link" }),
    })
    .strict(),
  z
    .object({
      kind: z.literal("text"),
      text: z
        .string()
        .transform(cleanText)
        .refine((text) => text.length > 0 && text.length <= PRIVACY_TEXT_MAX, {
          message: "privacy_text_length",
        }),
    })
    .strict(),
]);
export type PrivacyNotice = z.infer<typeof privacyNoticeSchema>;

/** Paragraphs are divided by empty lines; a single line break stays inside its paragraph. */
export function privacyParagraphs(text: string): string[] {
  return text
    .split(/\n[^\S\n]*(?:\n[^\S\n]*)+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}
