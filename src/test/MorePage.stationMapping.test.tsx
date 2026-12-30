import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn(async () => ({ error: null })));
const eqMock = vi.hoisted(() => vi.fn(async () => ({ error: null })));
const updateMock = vi.hoisted(() => vi.fn(() => ({ eq: eqMock })));

const authMock = vi.hoisted(() => ({
  user: { id: "user-1", email: "motorista@exemplo.com" },
  signOut: () => undefined,
}));
vi.mock("@/context/auth-context", () => ({
  useAuth: () => authMock,
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}));
vi.mock("@/components/SupportModals", () => ({
  SupportModal: () => null,
}));
vi.mock("@/components/CommandFreeMonthCard", () => ({
  CommandFreeMonthCard: () => null,
}));
vi.mock("@/components/WhatsAppLinkCard", () => ({
  WhatsAppLinkCard: () => null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: rpcMock,
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              display_name: "Motorista",
              avatar_url: null,
              role: null,
              station_mapping_enabled: true,
            },
          }),
        }),
      }),
      update: updateMock,
    }),
  },
}));

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/icons", () => {
  const icon = {};
  return {
    FontAwesomeIcon: () => null,
    iconBell: icon,
    iconBug: icon,
    iconChevronRight: icon,
    iconFileText: icon,
    iconHelpCircle: icon,
    iconInfo: icon,
    iconLightbulb: icon,
    iconLock: icon,
    iconLogOut: icon,
    iconMessageCircle: icon,
    iconMonitor: icon,
    iconMoon: icon,
    iconShield: icon,
    iconTrash2: icon,
    iconSun: icon,
    iconUser: icon,
  };
});
vi.mock("@/components/ui/switch", () => ({
  Switch: ({
    checked,
    onCheckedChange,
    disabled,
    "aria-label": ariaLabel,
  }: {
    checked: boolean;
    onCheckedChange: (value: boolean) => void;
    disabled?: boolean;
    "aria-label": string;
  }) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
    />
  ),
}));

import MorePage from "@/pages/MorePage";

describe("Configurações: mapeamento de postos", () => {
  it("desligar revoga o compartilhamento e apagar chama a RPC própria", async () => {
    render(
      <MemoryRouter>
        <MorePage />
      </MemoryRouter>,
    );
    const toggle = await screen.findByRole("switch", {
      name: "Ajudar a mapear postos e preços de forma anônima",
    });
    await waitFor(() => expect(toggle).toBeChecked());

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith("bino_revoke_station_sharing")
    );
    await waitFor(() => expect(toggle).not.toBeChecked());

    fireEvent.click(
      screen.getByRole("button", {
        name: "Apagar localização guardada dos postos",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Apagar localizações" }));
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith("bino_delete_station_locations")
    );

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith({
        station_mapping_enabled: true,
      })
    );
    expect(eqMock).toHaveBeenCalledWith("user_id", "user-1");
  });
});
