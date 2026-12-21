import { isNativeApp, PUBLIC_ORIGIN } from "@/lib/nativeBridge";

/**
 * Atualização automática da camada web do APK (OTA auto-hospedado).
 *
 * O pacote novo é publicado pelo próprio deploy de produção em
 * /ota/stable.json + /ota/bundle-<versão>.zip (scripts/package-ota.mjs),
 * com checksum SHA-256 conferido pelo plugin antes de instalar.
 * O modo é manual de propósito: nada de servidor da Capgo, nada de
 * estatística saindo do aparelho (statsUrl desligado no
 * capacitor.config.ts) e a decisão de baixar fica neste código.
 *
 * Fluxo: notifyAppReady() a cada abertura confirma que o pacote atual
 * funciona (sem isso o plugin volta sozinho pro pacote anterior);
 * havendo versão nova compatível com o APK instalado, ela baixa em
 * segundo plano e entra na próxima vez que o app for pra segundo
 * plano/abrir de novo — nunca recarrega na cara do usuário dirigindo.
 * Mudança nativa (permissão/plugin novo) continua exigindo APK novo:
 * o manifesto declara minNativeVersionCode e APK antigo demais
 * simplesmente ignora o pacote.
 */

export interface OtaManifest {
  version: string;
  url: string;
  checksum: string;
  minNativeVersionCode: number;
}

export const OTA_MANIFEST_URL = `${PUBLIC_ORIGIN}/ota/stable.json`;

/** Versão do pacote embutido neste build (commit do deploy). */
export const EMBEDDED_OTA_VERSION: string =
  (import.meta.env.VITE_OTA_VERSION as string | undefined) ?? "";

const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;

/**
 * Valida o manifesto antes de qualquer download: só aceita pacote do
 * nosso domínio, em /ota/, com checksum SHA-256 completo. Manifesto
 * fora do formato é ignorado (o app segue na versão atual).
 */
export function parseOtaManifest(value: unknown): OtaManifest | null {
  if (typeof value !== "object" || value === null) return null;
  const manifest = value as Record<string, unknown>;
  const { version, url, checksum, minNativeVersionCode } = manifest;
  if (typeof version !== "string" || !VERSION_PATTERN.test(version)) return null;
  if (typeof checksum !== "string" || !CHECKSUM_PATTERN.test(checksum)) return null;
  if (
    typeof minNativeVersionCode !== "number" ||
    !Number.isInteger(minNativeVersionCode) ||
    minNativeVersionCode < 1
  ) {
    return null;
  }
  if (typeof url !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.origin !== PUBLIC_ORIGIN) return null;
  if (parsed.pathname !== `/ota/bundle-${version}.zip`) return null;
  return { version, url, checksum, minNativeVersionCode };
}

export interface OtaDeviceState {
  embeddedVersion: string;
  currentVersion: string;
  nativeVersionCode: number;
}

/** Baixa só se for versão nova de verdade e o APK suportar o pacote. */
export function shouldDownloadOta(manifest: OtaManifest, device: OtaDeviceState): boolean {
  if (device.nativeVersionCode < manifest.minNativeVersionCode) return false;
  if (manifest.version === device.embeddedVersion) return false;
  if (manifest.version === device.currentVersion) return false;
  return true;
}

const CHECK_THROTTLE_MS = 15 * 60 * 1000;
let lastCheckAt = 0;
let checking = false;

async function checkForOtaUpdate(): Promise<void> {
  const now = Date.now();
  if (checking || now - lastCheckAt < CHECK_THROTTLE_MS) return;
  checking = true;
  lastCheckAt = now;
  try {
    const response = await fetch(OTA_MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) return;
    const manifest = parseOtaManifest(await response.json());
    if (!manifest) return;

    const [{ CapacitorUpdater }, { App }] = await Promise.all([
      import("@capgo/capacitor-updater"),
      import("@capacitor/app"),
    ]);
    const [{ bundle }, info] = await Promise.all([
      CapacitorUpdater.current(),
      App.getInfo(),
    ]);
    const nativeVersionCode = Number.parseInt(info.build, 10);
    if (
      !shouldDownloadOta(manifest, {
        embeddedVersion: EMBEDDED_OTA_VERSION,
        currentVersion: bundle.version,
        nativeVersionCode: Number.isNaN(nativeVersionCode) ? 0 : nativeVersionCode,
      })
    ) {
      return;
    }
    const downloaded = await CapacitorUpdater.download({
      url: manifest.url,
      version: manifest.version,
      checksum: manifest.checksum,
    });
    // Entra na próxima ida a segundo plano/abertura, sem recarregar agora.
    await CapacitorUpdater.next({ id: downloaded.id });
  } catch {
    // Sem rede, manifesto fora do ar ou download interrompido: o app
    // segue na versão atual e tenta de novo na próxima abertura.
  } finally {
    checking = false;
  }
}

/**
 * Liga o OTA no APK. Na web não faz nada (o navegador já recebe cada
 * deploy na hora). Chamar o quanto antes na abertura: o
 * notifyAppReady() é o que impede o rollback do pacote atual.
 */
export async function initOtaUpdates(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const [{ CapacitorUpdater }, { App }] = await Promise.all([
      import("@capgo/capacitor-updater"),
      import("@capacitor/app"),
    ]);
    await CapacitorUpdater.notifyAppReady();
    void checkForOtaUpdate();
    await App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void checkForOtaUpdate();
    });
  } catch {
    // Plugin indisponível nunca pode impedir o app de abrir.
  }
}
