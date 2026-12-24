import prisma from "@calcom/prisma";
import type { NextApiHandler } from "next";

/**
 * Flowko U38: a webhook with its own file under pages/ is not covered by the "App is disabled" check of
 * integrations/[...args]. While the app is off (App.enabled) it does not exist: 404, before anything is read.
 */
export function whenAppEnabled(dirName: string, handler: NextApiHandler): NextApiHandler {
  return async (req, res) => {
    const app = await prisma.app.findUnique({ where: { dirName }, select: { enabled: true } });
    if (!app?.enabled) return res.status(404).json({ message: "Not found" });
    return handler(req, res);
  };
}
