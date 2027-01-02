import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MaintenanceAlerts } from "@/components/MaintenanceAlerts";
import { notificationPermissionState, requestNotificationPermission } from "@/lib/nativeNotifications";
import type { MaintenanceAlert } from "@/types";

vi.mock("@/lib/nativeNotifications", () => ({
  notificationPermissionState: vi.fn(),
  requestNotificationPermission: vi.fn(),
}));

const alert = {
  status: "warning", kmRemaining: 230, kmSinceChange: 9770,
  service: { id: "revision", serviceName: "Óleo" },
  vehicle: { brand: "Truck", model: "Teste", plate: "LAB0000" },
} as MaintenanceAlert;
const activation = () => screen.findByRole("button", { name: "Ativar avisos" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(notificationPermissionState).mockResolvedValue("prompt");
});
afterEach(() => { sessionStorage.removeItem("notif-dismissed"); });

it("sem alerta real nem consulta a permissão", () => {
  render(<MaintenanceAlerts alerts={[]} />);
  expect(notificationPermissionState).not.toHaveBeenCalled();
  expect(requestNotificationPermission).not.toHaveBeenCalled();
});

it("explica com o serviço visível e respeita a dispensa ao voltar", async () => {
  const { unmount } = render(<MaintenanceAlerts alerts={[alert]} />);
  await activation();
  expect(screen.getByText(/230 km/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
  unmount();
  render(<MaintenanceAlerts alerts={[alert]} />);
  expect(notificationPermissionState).toHaveBeenCalledTimes(1);
  expect(requestNotificationPermission).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
});

it.each(["granted", "denied", "unsupported"] as const)("sem insistir para permissão %s", async permission => {
  vi.mocked(notificationPermissionState).mockResolvedValue(permission);
  render(<MaintenanceAlerts alerts={[alert]} />);
  await waitFor(() => expect(notificationPermissionState).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText(/230 km/)).toBeVisible();
});

it.each([true, false])("só pede após ação, uma vez, e mantém o alerta após %s", async granted => {
  vi.mocked(requestNotificationPermission).mockResolvedValue(granted);
  render(<MaintenanceAlerts alerts={[alert]} />);
  const button = await activation();
  expect(requestNotificationPermission).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(await screen.findByRole("status")).toHaveTextContent(granted ? /permitidas/ : /continuam/);
  expect(requestNotificationPermission).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/230 km/)).toBeVisible();
});

it("falha técnica mantém o serviço e a possibilidade de adiar", async () => {
  vi.mocked(requestNotificationPermission).mockRejectedValue(new Error("falha interna"));
  render(<MaintenanceAlerts alerts={[alert]} />);
  fireEvent.click(await activation());
  expect(await screen.findByRole("status")).toHaveTextContent(/Não deu pra ativar/);
  expect(screen.queryByText(/falha interna/)).toBeNull();
  expect(screen.getByRole("button", { name: "Agora não" })).toBeEnabled();
});
