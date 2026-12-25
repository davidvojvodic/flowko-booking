// Flowko U41: /settings/podjetje/spletne-rezervacije, the owner's settings of the booking page (/<business>). The guard
// runs here, per page. The form is the client view OnlineBookingView, which reads its settings itself.
import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import SettingsHeader from "@calcom/features/settings/appDir/SettingsHeader";
import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import { requireOnlineSettingsPage } from "@lib/flowko/settingsPage";
import { _generateMetadata, getTranslate } from "app/_utils";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import OnlineBookingView from "~/flowko-settings/online-booking-view";

export const generateMetadata = async () =>
  await _generateMetadata(
    (t) => t("flowko_online_settings_title"),
    (t) => t("flowko_online_settings_description"),
    undefined,
    undefined,
    "/settings/podjetje/spletne-rezervacije"
  );

const Page = async () => {
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
  if (!session?.user?.id) {
    return redirect("/auth/login");
  }
  await requireOnlineSettingsPage(session.user.id);
  const t = await getTranslate();

  return (
    <SettingsHeader
      title={t("flowko_online_settings_title")}
      description={t("flowko_online_settings_description")}
      borderInShellHeader={true}>
      <OnlineBookingView />
    </SettingsHeader>
  );
};

export default Page;
