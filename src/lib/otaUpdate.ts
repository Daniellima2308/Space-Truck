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
 * Fluxo: confirmOtaAppReady() só depois que a interface montou
 * confirma que o pacote atual funciona (sem isso o plugin volta
 * sozinho pro pacote anterior — confirmar antes desarmaria o
 * rollback de um pacote que abre em tela branca). Havendo versão
 * nova compatível, ela baixa em segundo plano e é registrada no
 * plugin com next(): entra quando o app vai pra segundo plano ou é
 * reaberto, sem recarregar na frente do usuário. O registro manual
 * anterior (localStorage + set na abertura) dependia de o processo
 * morrer de verdade; com o app só minimizado, a atualização nunca
 * entrava. Pacote já baixado numa tentativa anterior é reaproveitado
 * sem baixar de novo, e falha de download tenta de novo na próxima
 * volta ao app em vez de esperar o intervalo inteiro.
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
  if (manifest.version === device.currentVersion) return false;
  // Já embutido no APK e nenhum OTA ativo: nada a baixar. Se um OTA
  // mais novo está ativo e o manifesto voltou pra versão embutida
  // (redeploy de commit antigo), baixar é o caminho de volta.
  if (manifest.version === device.embeddedVersion && device.currentVersion === "builtin") {
    return false;
  }
  return true;
}

const CHECK_THROTTLE_MS = 15 * 60 * 1000;
const RETRY_MIN_INTERVAL_MS = 60 * 1000;
const STATUS_KEY = "space-truck-ota-status";
const PENDING_KEY = "space-truck-ota-pending";
let nextCheckAt = 0;

/** Só pros testes: zera o intervalo entre checagens. */
export function resetOtaCheckThrottle(): void {
  nextCheckAt = 0;
  checking = false;
}
let checking = false;

interface PendingOta {
  id: string;
  version: string;
}

function readPendingOta(): PendingOta | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingOta>;
    if (typeof parsed.id === "string" && typeof parsed.version === "string") {
      return { id: parsed.id, version: parsed.version };
    }
  } catch {
    // Registro ilegível é descartado abaixo.
  }
  return null;
}

function writePendingOta(pending: PendingOta | null): void {
  try {
    if (pending) localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Sem armazenamento, o pacote baixado só não entra sozinho.
  }
}

interface OtaStatus {
  at: number;
  result: string;
  version?: string;
  error?: string;
}

/** Último resultado da checagem, pra diagnóstico sem log do aparelho. */
function recordOtaStatus(status: Omit<OtaStatus, "at">): void {
  try {
    localStorage.setItem(STATUS_KEY, JSON.stringify({ at: Date.now(), ...status }));
  } catch {
    // Diagnóstico nunca pode quebrar a atualização.
  }
}

export function readOtaStatus(): OtaStatus | null {
  try {
    const raw = localStorage.getItem(STATUS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OtaStatus>;
    if (typeof parsed.at === "number" && typeof parsed.result === "string") {
      return parsed as OtaStatus;
    }
  } catch {
    // Registro ilegível: sem diagnóstico.
  }
  return null;
}

/**
 * Aplica o pacote pendente logo na abertura, antes da interface:
 * recarregar aqui não perde formulário nenhum. Retorna true se
 * mandou aplicar (a página vai recarregar no pacote novo).
 */
async function applyPendingOtaOnLaunch(): Promise<boolean> {
  const pending = readPendingOta();
  if (!pending) return false;
  const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
  const { bundle } = await CapacitorUpdater.current();
  if (bundle.version === pending.version) {
    writePendingOta(null);
    return false;
  }
  const { bundles } = await CapacitorUpdater.list();
  if (!bundles.some((candidate) => candidate.id === pending.id)) {
    writePendingOta(null);
    return false;
  }
  await CapacitorUpdater.set({ id: pending.id });
  return true;
}

async function checkForOtaUpdate(): Promise<void> {
  const now = Date.now();
  if (checking || now < nextCheckAt) return;
  checking = true;
  try {
    const response = await fetch(OTA_MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) {
      nextCheckAt = now + RETRY_MIN_INTERVAL_MS;
      recordOtaStatus({ result: "manifesto-indisponivel", error: String(response.status) });
      return;
    }
    const manifest = parseOtaManifest(await response.json());
    if (!manifest) {
      nextCheckAt = now + CHECK_THROTTLE_MS;
      recordOtaStatus({ result: "manifesto-invalido" });
      return;
    }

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
      // Já está na versão do manifesto: só agora consome o intervalo
      // longo. Falha antes disso tenta de novo na próxima volta.
      nextCheckAt = now + CHECK_THROTTLE_MS;
      recordOtaStatus({ result: "atualizado", version: manifest.version });
      return;
    }

    // Pacote dessa versão já baixado antes (download ok, aplicação
    // que não aconteceu): registra de novo sem baixar 5 MB outra vez.
    const { bundles } = await CapacitorUpdater.list();
    const existing = bundles.find(
      (candidate) =>
        candidate.version === manifest.version &&
        (candidate.status === "pending" || candidate.status === "success"),
    );
    const ready =
      existing ??
      (await CapacitorUpdater.download({
        url: manifest.url,
        version: manifest.version,
        checksum: manifest.checksum,
      }));
    if (ready.status === "error") {
      nextCheckAt = now + RETRY_MIN_INTERVAL_MS;
      recordOtaStatus({ result: "download-erro", version: manifest.version });
      return;
    }
    // next() é o caminho nativo: o plugin aplica ao ir pra segundo
    // plano ou reabrir, com rollback se o pacote novo não confirmar
    // saúde. O registro local fica como reserva pra abertura fria.
    await CapacitorUpdater.next({ id: ready.id });
    writePendingOta({ id: ready.id, version: manifest.version });
    nextCheckAt = now + CHECK_THROTTLE_MS;
    recordOtaStatus({ result: "baixado-aguardando-aplicar", version: manifest.version });
  } catch (error) {
    // Sem rede, manifesto fora do ar ou download interrompido: o app
    // segue na versão atual e tenta de novo na próxima volta, sem
    // esperar o intervalo longo (só o mínimo entre tentativas).
    nextCheckAt = now + RETRY_MIN_INTERVAL_MS;
    recordOtaStatus({
      result: "falha",
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    checking = false;
  }
}

/**
 * Liga o OTA no APK. Na web não faz nada (o navegador já recebe cada
 * deploy na hora). Chamar o quanto antes na abertura: aplica o
 * pacote pendente antes da interface e procura versão nova.
 * A confirmação de saúde é separada (confirmOtaAppReady).
 */
export async function initOtaUpdates(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    if (await applyPendingOtaOnLaunch()) return;
    const { App } = await import("@capacitor/app");
    void checkForOtaUpdate();
    await App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void checkForOtaUpdate();
    });
  } catch {
    // Plugin indisponível nunca pode impedir o app de abrir.
  }
}

/**
 * Confirma que o pacote atual abriu de verdade. Chamar só depois
 * que a interface montou: sem essa confirmação dentro do prazo, o
 * plugin volta sozinho pro pacote anterior (rollback).
 */
export async function confirmOtaAppReady(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    await CapacitorUpdater.notifyAppReady();
  } catch {
    // Sem confirmação o plugin faz rollback: comportamento seguro.
  }
}
