// Flowko U42: who is signed in while a customer's page or request is answered, null = nobody. Server only.
import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import { cookies, headers } from "next/headers";

export async function readSessionUserId(): Promise<number | null> {
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
  return session?.user?.id ?? null;
}
