import { LocalNotifications } from "@capacitor/local-notifications";
import { isNativeApp } from "@/lib/nativeBridge";

/**
 * Alertas de manutenção: na web Notification API; no APK notificação
 * local do Android (a Notification API não existe no WebView, então o
 * convite sumia e nenhum alerta chegava).
 */

export async function notificationPermissionState(): Promise<
  "granted" | "denied" | "prompt" | "unsupported"
> {
  if (isNativeApp()) {
    const { display } = await LocalNotifications.checkPermissions();
    return display === "prompt-with-rationale" ? "prompt" : display;
  }
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission === "default" ? "prompt" : Notification.permission;
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (isNativeApp()) {
    const { display } = await LocalNotifications.requestPermissions();
    return display === "granted";
  }
  if (!("Notification" in window)) return false;
  return (await Notification.requestPermission()) === "granted";
}

let nextNotificationId = Math.floor(Date.now() / 1000) % 1_000_000_000;

export async function showLocalNotification(
  title: string,
  body: string,
): Promise<void> {
  if (isNativeApp()) {
    const { display } = await LocalNotifications.checkPermissions();
    if (display !== "granted") return;
    nextNotificationId += 1;
    await LocalNotifications.schedule({
      notifications: [{ id: nextNotificationId, title, body }],
    });
    return;
  }
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  new Notification(title, { body, icon: "/logo.png" });
}
