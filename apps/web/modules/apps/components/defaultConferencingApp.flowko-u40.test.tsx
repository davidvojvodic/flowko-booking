// Flowko U40: after "set as default" Cal offers to put the new app on the event types. That is a change to event types,
// so the dialog comes only while Cal's own screens are open; the default app itself is an account setting and stays.
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InstalledConferencingApps } from "./ConferencingAppsViewWebWrapper";

const mockMe = vi.fn();
const saveDefaultApp = vi.fn();
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({
      viewer: { apps: { getUsersDefaultConferencingApp: { invalidate: vi.fn() } } },
    }),
    viewer: {
      flowko: { business: { me: { useQuery: () => mockMe() } } },
      apps: {
        updateUserDefaultConferencingApp: {
          useMutation: () => ({ mutate: saveDefaultApp, isPending: false }),
        },
      },
      eventTypes: {
        bulkUpdateToDefaultLocation: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      },
    },
  },
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("@calcom/app-store/_components/AppSettings", () => ({ AppSettings: () => null }));
vi.mock("@calcom/app-store/InstallAppButton", () => ({ InstallAppButton: () => null }));
vi.mock("@calcom/app-store/locations", () => ({ getLocationFromApp: () => ({ linkType: "dynamic" }) }));
vi.mock("@calcom/app-store/_utils/getAppDescription", () => ({ getAppDescription: () => "" }));
vi.mock("@calcom/features/settings/appDir/SettingsHeader", () => ({ default: () => null }));
vi.mock("@calcom/features/apps/components/DisconnectIntegrationModal", () => ({ default: () => null }));
vi.mock("@calcom/features/apps/components/AppSetDefaultLinkDialog", () => ({
  AppSetDefaultLinkDialog: () => null,
}));
vi.mock("@calcom/features/eventtypes/components/BulkEditDefaultForEventsModal", () => ({
  BulkEditDefaultForEventsModal: () => <div>the event types dialog</div>,
}));
vi.mock("@calcom/web/modules/apps/components/AppListCardWebWrapper", () => ({
  default: ({ actions }: { actions: ReactNode }) => <div>{actions}</div>,
}));
vi.mock("@calcom/ui/components/dropdown", () => {
  const passthrough = ({ children }: { children: ReactNode }) => <div>{children}</div>;
  return {
    Dropdown: passthrough,
    DropdownMenuTrigger: passthrough,
    DropdownMenuContent: passthrough,
    DropdownMenuItem: passthrough,
    DropdownItem: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
  };
});

const ZOOM = { slug: "zoom", name: "Zoom", type: "zoom_video", teams: [], userCredentialIds: [3] };

async function setZoomAsDefault(): Promise<void> {
  render(
    <InstalledConferencingApps
      disconnectIntegrationModalCtrl={{
        isModalOpen: () => false,
        credentialId: null,
        close: vi.fn(),
        disconnect: vi.fn(),
      }}
      integrations={{ items: [{ ...ZOOM, invalidCredentialIds: [] }] } as never}
      defaultConferencingApp={undefined}
      eventTypes={[{ id: 7, title: "Posvet" }] as never}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "set_as_default" }));
  expect(saveDefaultApp.mock.calls[0][0]).toMatchObject({ appSlug: "zoom" });
  await act(async () => saveDefaultApp.mock.calls[0][1].onSuccess());
}

describe("the default conferencing app (U40)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("the owner of a team sets it and is offered no event types", async () => {
    mockMe.mockReturnValue({ data: { role: "OWNER", hidesCalScreens: true } });
    await setZoomAsDefault();
    expect(screen.queryByText("the event types dialog")).toBeNull();
  });

  it.each([
    ["an owner who works alone", { data: { role: "OWNER", hidesCalScreens: false } }],
    ["a user in no business", { data: null }],
  ])("%s is offered the event types as before", async (_name, answer) => {
    mockMe.mockReturnValue(answer);
    await setZoomAsDefault();
    expect(screen.getByText("the event types dialog")).toBeInTheDocument();
  });
});
