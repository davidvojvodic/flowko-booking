// Flowko U41: the one address the business's own mails go to (a new online visit, a customer's cancellation), also named
// in the settings. Server only.
import isSmsCalEmail from "@calcom/lib/isSmsCalEmail";
import { FlowkoBusinessRole } from "@calcom/prisma/enums";
import type { FlowkoDb } from "./db";

/** `ownerFallback` = there is no business e-mail, so it is the owner's login. */
export type SalonMailAddress = { address: string; ownerFallback: boolean };

/**
 * The business e-mail, else the owner's login, read through the member (the excludeLockedUsers extension never hides it;
 * an owner always has a login). null = nobody gets the mail: the owner is locked, or the address is only a placeholder.
 */
export async function salonMailAddress(
  db: FlowkoDb,
  business: { id: number; email: string | null }
): Promise<SalonMailAddress | null> {
  let address = business.email;
  const ownerFallback = !address;
  if (!address) {
    const owner = await db.flowkoBusinessMember.findFirst({
      where: { businessId: business.id, role: FlowkoBusinessRole.OWNER },
      select: { user: { select: { email: true, locked: true } } },
    });
    if (owner?.user && !owner.user.locked) address = owner.user.email;
  }
  return address && !isSmsCalEmail(address) ? { address, ownerFallback } : null;
}
