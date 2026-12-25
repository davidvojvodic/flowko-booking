// Flowko U41: the frame around every public request of the booking page (route handlers under app/api/flowko). In this
// order: from our own page, at most 16 kB, exactly the fields asked for, so many a minute per connection, then the
// handler. „From our own page“ is the Origin header, which browsers send with every POST: no cookie is needed, so it
// also works in the browsers inside other apps. A refusal is `{ code }` and never repeats what was sent; what goes
// wrong unexpectedly is logged by its class and code only, because a message can quote the request.
import { checkRateLimitAndThrowError } from "@calcom/lib/checkRateLimitAndThrowError";
import { WEBAPP_URL } from "@calcom/lib/constants";
import getIP from "@calcom/lib/getIP";
import { HttpError } from "@calcom/lib/http-error";
import logger from "@calcom/lib/logger";
import { piiHasher } from "@calcom/lib/server/PiiHasher";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { z } from "zod";

const log = logger.getSubLogger({ prefix: ["flowko-public-request"] });

export const PUBLIC_REQUEST_MAX_BYTES = 16 * 1024;

export type PublicRequestOptions<T> = {
  /** Names the counter and the log line; a fixed word, never something from the request. */
  name: string;
  /** Requests a minute per connection. */
  perMinute: number;
  /** A strict object schema. */
  schema: z.ZodType<T>;
};

/** An answer that no cache keeps. */
export function publicAnswer(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** What a log may say of a failure: its class and its code (a word from code, never from the request). */
export function failureOf(error: unknown): { error: string; code?: string } {
  if (!(error instanceof Error)) return { error: "unknown" };
  const { code } = error as { code?: unknown };
  return typeof code === "string" ? { error: error.name, code } : { error: error.name };
}

/** The body as text, or null as soon as it is longer than allowed (its stated length is not trusted). */
export async function readBody(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length")) > PUBLIC_REQUEST_MAX_BYTES) return null;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > PUBLIC_REQUEST_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A POST route handler: `handle` runs only for a request that passed everything above. */
export function publicPost<T>(
  { name, perMinute, schema }: PublicRequestOptions<T>,
  handle: (data: T, req: NextRequest) => Promise<NextResponse>
): (req: NextRequest) => Promise<NextResponse> {
  return async (req) => {
    try {
      if (req.headers.get("origin") !== new URL(WEBAPP_URL).origin) {
        return publicAnswer({ code: "forbidden" }, 403);
      }
      const body = await readBody(req);
      if (body === null) return publicAnswer({ code: "too_large" }, 413);
      const parsed = schema.safeParse(parseJson(body));
      if (!parsed.success) return publicAnswer({ code: "bad_request" }, 400);
      await checkRateLimitAndThrowError({
        rateLimitingType: "core",
        identifier: `flowkoOnline${name}:${piiHasher.hash(getIP(req))}`,
        opts: { limit: { limit: perMinute, duration: "60s" } },
      });
      const response = await handle(parsed.data, req);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (error) {
      if (error instanceof HttpError && error.statusCode === 429)
        return publicAnswer({ code: "too_many" }, 429);
      log.error("public request failed", { request: name, ...failureOf(error) });
      return publicAnswer({ code: "server_error" }, 500);
    }
  };
}
