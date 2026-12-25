// Flowko U41: one public request of the booking page or of „Vaš termin“, from the browser. Without cookies or anything kept on the device,
// so it also works in the browsers inside other apps.
"use client";

export type OnlinePath =
  | "rezervacija/pregled"
  | "rezervacija/dan"
  | "rezervacija/termin"
  | "prestavitev/pregled"
  | "prestavitev/dan"
  | "prestavitev/termin"
  | "odpoved";
export type OnlineReply = { status: number; answer: { code: string } };

/** The server's reply, or null when there is none to read: no connection, given up, or no answer in time. */
export async function postOnline(
  path: OnlinePath,
  body: string,
  patienceMs: number,
  controller = new AbortController()
): Promise<OnlineReply | null> {
  const timer = setTimeout(() => controller.abort(), patienceMs);
  try {
    const response = await fetch(`/api/flowko/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      signal: controller.signal,
    });
    const answer = await response.json();
    return typeof answer?.code === "string" ? { status: response.status, answer } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
