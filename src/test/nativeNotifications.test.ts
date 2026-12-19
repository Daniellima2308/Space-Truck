import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  notificationPermissionState,
  requestNotificationPermission,
  showLocalNotification,
} from "@/lib/nativeNotifications";

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(),
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  schedule: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.isNativePlatform },
}));
vi.mock("@capacitor/app", () => ({ App: { addListener: vi.fn(), exitApp: vi.fn() } }));
vi.mock("@capacitor/browser", () => ({ Browser: { open: vi.fn() } }));
vi.mock("@capacitor/clipboard", () => ({ Clipboard: { write: vi.fn() } }));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Filesystem: { writeFile: vi.fn() },
}));
vi.mock("@capacitor/share", () => ({ Share: { share: vi.fn() } }));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: {
    checkPermissions: mocks.checkPermissions,
    requestPermissions: mocks.requestPermissions,
    schedule: mocks.schedule,
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isNativePlatform.mockReturnValue(true);
  mocks.checkPermissions.mockResolvedValue({ display: "prompt" });
  mocks.requestPermissions.mockResolvedValue({ display: "granted" });
  mocks.schedule.mockResolvedValue({ notifications: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("nativeNotifications no APK", () => {
  it("permissão e alerta usam notificação local do Android", async () => {
    await expect(notificationPermissionState()).resolves.toBe("prompt");
    await expect(requestNotificationPermission()).resolves.toBe(true);

    mocks.checkPermissions.mockResolvedValue({ display: "granted" });
    await showLocalNotification("Alerta", "Manutenção próxima");
    expect(mocks.schedule).toHaveBeenCalledWith({
      notifications: [
        expect.objectContaining({ title: "Alerta", body: "Manutenção próxima" }),
      ],
    });
  });

  it("sem permissão não agenda nada", async () => {
    mocks.checkPermissions.mockResolvedValue({ display: "denied" });
    await showLocalNotification("Alerta", "Manutenção próxima");
    expect(mocks.schedule).not.toHaveBeenCalled();
  });
});

describe("nativeNotifications na web", () => {
  it("mantém Notification API", async () => {
    mocks.isNativePlatform.mockReturnValue(false);
    const notification = vi.fn();
    vi.stubGlobal("Notification", Object.assign(notification, {
      permission: "granted",
      requestPermission: vi.fn(async () => "granted"),
    }));

    await expect(notificationPermissionState()).resolves.toBe("granted");
    await expect(requestNotificationPermission()).resolves.toBe(true);
    await showLocalNotification("Alerta", "Manutenção próxima");
    expect(notification).toHaveBeenCalledWith("Alerta", {
      body: "Manutenção próxima",
      icon: "/logo.png",
    });
  });
});

describe("nativeNotifications bordas", () => {
  it("prompt-with-rationale vira prompt", async () => {
    mocks.checkPermissions.mockResolvedValue({ display: "prompt-with-rationale" });
    await expect(notificationPermissionState()).resolves.toBe("prompt");
  });

  it("web sem Notification é unsupported e não pede nem mostra", async () => {
    mocks.isNativePlatform.mockReturnValue(false);
    vi.stubGlobal("Notification", undefined);
    // jsdom pode manter a propriedade; remove pra simular WebView sem API.
    delete (window as unknown as Record<string, unknown>).Notification;
    await expect(notificationPermissionState()).resolves.toBe("unsupported");
    await expect(requestNotificationPermission()).resolves.toBe(false);
    await expect(showLocalNotification("Alerta", "oi")).resolves.toBeUndefined();
  });
});
