import { createRouterCaller } from "app/_trpc/context";
import type { PageProps as ServerPageProps } from "app/_types";
import { _generateMetadata } from "app/_utils";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { UserRepository } from "@calcom/features/users/repositories/UserRepository";
import { APP_NAME } from "@calcom/lib/constants";
import prisma from "@calcom/prisma";
import { meRouter } from "@calcom/trpc/server/routers/viewer/me/_router";

import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import { redirectIfCalScreensHidden } from "@lib/flowko/calScreensPage"; // Flowko U40

import Page from "~/getting-started/[[...step]]/onboarding-view";

export const generateMetadata = async ({ params }: ServerPageProps) => {
  const stepParam = (await params).step;
  const step = stepParam && Array.isArray(stepParam) ? stepParam.join("/") : "";
  return await _generateMetadata(
    (t) => `${APP_NAME} - ${t("getting_started")}`,
    () => "",
    true,
    undefined,
    `/getting-started${step ? `/${step}` : ""}`
  );
};

const ServerPage = async ({ params, searchParams }: ServerPageProps) => {
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });

  if (!session?.user?.id) {
    return redirect("/auth/login");
  }

  const userRepo = new UserRepository(prisma);
  const meCaller = await createRouterCaller(meRouter);

  const [userTeams, user] = await Promise.all([
    userRepo.findUserTeams({
      id: session.user.id,
    }),
    meCaller.get(),
  ]);

  if (!userTeams || !user) {
    return redirect("/auth/login");
  }

  // Flowko U40: the set-up also has the working hours, so it is closed with Cal's screens once it is done. Before that
  // everybody stays: the shell sends a user with an unfinished set-up here.
  if (user.completedOnboarding) await redirectIfCalScreensHidden(session.user.id);

  return <Page user={user} hasPendingInvites={!!userTeams.teams.find((team) => team.accepted === false)} />;
};

export default ServerPage;
