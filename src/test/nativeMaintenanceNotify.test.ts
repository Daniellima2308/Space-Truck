import { describe, expect, it, vi } from "vitest";
import { checkAndNotifyMaintenance } from "@/lib/maintenance";
import type { MaintenanceAlert } from "@/types";

const mocks = vi.hoisted(() => ({ showLocalNotification: vi.fn(async () => undefined) }));

vi.mock("@/lib/nativeNotifications", () => ({
  showLocalNotification: mocks.showLocalNotification,
}));

describe("checkAndNotifyMaintenance", () => {
  it("manda alerta vencido e próximo pela notificação local", () => {
    const alerts = [
      { status: "overdue", service: { serviceName: "Óleo" } },
      { status: "warning", service: { serviceName: "Freio" } },
    ] as unknown as MaintenanceAlert[];

    checkAndNotifyMaintenance(alerts);

    expect(mocks.showLocalNotification).toHaveBeenCalledTimes(2);
    expect(mocks.showLocalNotification).toHaveBeenCalledWith(
      "Alerta Space Truck 🚛",
      expect.stringContaining("Óleo está Vencida"),
    );
    expect(mocks.showLocalNotification).toHaveBeenCalledWith(
      "Alerta Space Truck 🚛",
      expect.stringContaining("Freio está Próxima"),
    );
  });
});
