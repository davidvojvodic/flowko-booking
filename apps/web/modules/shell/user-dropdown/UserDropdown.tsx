import { SUPPORT_MAIL_ADDRESS } from "@calcom/lib/constants";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import useMeQuery from "@calcom/trpc/react/hooks/useMeQuery";
import { useFlowkoHidesCalScreens } from "@calcom/web/lib/flowko/useFlowkoHidesCalScreens"; // Flowko U27
import classNames from "@calcom/ui/classNames";
import { Avatar } from "@calcom/ui/components/avatar";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "@coss/ui/components/menu";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleHelpIcon,
  LogOutIcon,
  MoonIcon,
  SettingsIcon,
  UserIcon,
} from "@coss/ui/icons";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { useState } from "react";

interface UserDropdownProps {
  small?: boolean;
}

// Flowko: no Help Scout Beacon. Upstream polled window.Beacon every second, for as long as the menu was
// mounted, to send it the username and screen size; this fork loads no Beacon widget (Help is a mailto)
export function UserDropdown({ small }: UserDropdownProps) {
  const { t } = useLocale();
  const { data: user, isPending } = useMeQuery();
  const hidesCalScreens = useFlowkoHidesCalScreens(); // Flowko U27

  const [menuOpen, setMenuOpen] = useState(false);

  // Prevent rendering dropdown if user isn't available.
  // We don't want to show nameless user.
  if (!user && !isPending) {
    return null;
  }

  return (
    <Menu open={menuOpen} onOpenChange={setMenuOpen}>
      <MenuTrigger
        disabled={isPending}
        render={
          <button
            data-testid="user-dropdown-trigger-button"
            className={classNames(
              "hover:bg-emphasis todesktop:!bg-transparent group mx-0 flex w-full cursor-pointer appearance-none items-center rounded-full text-left outline-none transition focus:outline-none focus:ring-0 md:rounded-none lg:rounded",
              small ? "p-2" : "px-2 py-1.5"
            )}
          />
        }>
        <span
          className={classNames(
            small ? "h-4 w-4" : "h-5 w-5 ltr:mr-2 rtl:ml-2",
            "relative shrink-0 rounded-full"
          )}>
          <Avatar
            size={small ? "xs" : "xsm"}
            imageSrc={user?.avatarUrl ?? user?.avatar}
            alt={
              user?.username ? t("user_avatar_alt", { username: user.username }) : t("nameless_user_avatar")
            }
            className="overflow-hidden"
          />
          <span
            className={classNames(
              "border-muted absolute -bottom-1 -right-1 rounded-full border bg-green-500",
              small ? "-bottom-0.5 -right-0.5 h-2.5 w-2.5" : "-bottom-0.5 right-0 h-2 w-2"
            )}
          />
        </span>
        {!small && (
          <span className="flex grow items-center gap-2">
            <span className="w-24 shrink-0 text-sm leading-none">
              <span className="text-emphasis block truncate py-0.5 font-medium leading-normal">
                {isPending ? t("loading") : (user?.name ?? t("nameless_user"))}
              </span>
            </span>
            {menuOpen ? (
              <ChevronUpIcon
                className="group-hover:text-subtle text-muted h-4 w-4 shrink-0 transition rtl:mr-4"
                aria-hidden="true"
              />
            ) : (
              <ChevronDownIcon
                className="group-hover:text-subtle text-muted h-4 w-4 shrink-0 transition rtl:mr-4"
                aria-hidden="true"
              />
            )}
          </span>
        )}
      </MenuTrigger>

      <>
        <MenuPopup align="start">
          <>
            <MenuItem render={<Link href="/settings/my-account/profile" />}>
              <UserIcon />
              {t("my_profile")}
            </MenuItem>
            <MenuItem render={<Link href="/settings/my-account/general" />}>
              <SettingsIcon />
              {t("my_settings")}
            </MenuItem>
            {/* Flowko U27, U40: Out of office only for a user whose Cal screens are open */}
            {!hidesCalScreens && (
              <MenuItem render={<Link href="/settings/my-account/out-of-office" />}>
                <MoonIcon />
                {t("out_of_office")}
              </MenuItem>
            )}
            <MenuSeparator />
          </>

          {/* Flowko: no "Visit roadmap" item; it opened https://cal.com/roadmap (ROADMAP), Cal.com's own product roadmap */}
          {/* Flowko: Help e-mails the support address. Upstream opened window.Support, a widget this fork does not load */}
          {SUPPORT_MAIL_ADDRESS.length > 0 && (
            <>
              <MenuItem render={<a href={`mailto:${SUPPORT_MAIL_ADDRESS}`} />}>
                <CircleHelpIcon />
                {t("help")}
              </MenuItem>
              <MenuSeparator />
            </>
          )}

          <MenuItem
            variant="destructive"
            onClick={() => {
              signOut({ callbackUrl: "/auth/logout" });
            }}>
            <LogOutIcon />
            {t("sign_out")}
          </MenuItem>
        </MenuPopup>
      </>
    </Menu>
  );
}
