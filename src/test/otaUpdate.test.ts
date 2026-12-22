import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ isNative: true }));
const updater = vi.hoisted(() => ({
  notifyAppReady: vi.fn(async () => ({})),
  current: vi.fn(async () => ({
    bundle: { id: "builtin", version: "builtin", downloaded: "", checksum: "", status: "success" },
    native: "1.1",
  })),
  download: vi.fn(async () => ({
    id: "bundle-1",
    version: "abc123",
    downloaded: "",
    checksum: "",
    status: "pending",
  })),
  set: vi.fn(async () => ({})),
  next: vi.fn(async () => ({})),
  list: vi.fn(async () => ({ bundles: [] as { id: string; version: string; status?: string }[] })),
}));
const appPlugin = vi.hoisted(() => ({
  getInfo: vi.fn(async () => ({ build: "2", version: "1.1" })),
  addListener: vi.fn(async () => ({ remove: vi.fn(async () => undefined) })),
}));

vi.mock("@/lib/nativeBridge", () => ({
  PUBLIC_ORIGIN: "https://spacetruckapp.com",
  isNativeApp: () => native.isNative,
}));
vi.mock("@capgo/capacitor-updater", () => ({ CapacitorUpdater: updater }));
vi.mock("@capacitor/app", () => ({ App: appPlugin }));

import {
  confirmOtaAppReady,
  initOtaUpdates,
  parseOtaManifest,
  readOtaStatus,
  resetOtaCheckThrottle,
  shouldDownloadOta,
} from "@/lib/otaUpdate";

const CHECKSUM = "a".repeat(64);
const validManifest = {
  version: "abc123",
  url: "https://spacetruckapp.com/ota/bundle-abc123.zip",
  checksum: CHECKSUM,
  minNativeVersionCode: 2,
};

describe("parseOtaManifest", () => {
  it("aceita manifesto válido do nosso domínio", () => {
    expect(parseOtaManifest(validManifest)).toEqual(validManifest);
  });

  it.each([
    null,
    "texto",
    { ...validManifest, version: "../etc" },
    { ...validManifest, checksum: "curto" },
    { ...validManifest, minNativeVersionCode: 0 },
    { ...validManifest, minNativeVersionCode: 1.5 },
    { ...validManifest, url: "https://exemplo.com/ota/bundle-abc123.zip" },
    { ...validManifest, url: "https://spacetruckapp.com/ota/outro.zip" },
    { ...validManifest, url: "não é url" },
  ])("rejeita manifesto fora do formato: %j", (value) => {
    expect(parseOtaManifest(value)).toBeNull();
  });
});

describe("shouldDownloadOta", () => {
  const device = { embeddedVersion: "velha", currentVersion: "builtin", nativeVersionCode: 2 };

  it("baixa versão nova compatível", () => {
    expect(shouldDownloadOta(validManifest, device)).toBe(true);
  });

  it("ignora pacote que exige APK mais novo", () => {
    expect(shouldDownloadOta(validManifest, { ...device, nativeVersionCode: 1 })).toBe(false);
  });

  it("ignora a versão já embutida no APK", () => {
    expect(shouldDownloadOta(validManifest, { ...device, embeddedVersion: "abc123" })).toBe(false);
  });

  it("volta pra versão embutida se um OTA mais novo está ativo (redeploy antigo)", () => {
    expect(
      shouldDownloadOta(validManifest, {
        embeddedVersion: "abc123",
        currentVersion: "mais-nova",
        nativeVersionCode: 2,
      }),
    ).toBe(true);
  });

  it("ignora a versão já ativa via OTA", () => {
    expect(shouldDownloadOta(validManifest, { ...device, currentVersion: "abc123" })).toBe(false);
  });
});

describe("initOtaUpdates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetOtaCheckThrottle();
    localStorage.clear();
    native.isNative = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => validManifest })),
    );
  });

  it("na web não faz nada", async () => {
    native.isNative = false;
    await initOtaUpdates();
    await confirmOtaAppReady();
    expect(updater.notifyAppReady).not.toHaveBeenCalled();
    expect(updater.download).not.toHaveBeenCalled();
  });

  it("baixa o novo com checksum e registra next() pra aplicar ao fechar e reabrir", async () => {
    await initOtaUpdates();
    await vi.waitFor(() =>
      expect(localStorage.getItem("space-truck-ota-pending")).not.toBeNull(),
    );
    expect(updater.download).toHaveBeenCalledWith({
      url: validManifest.url,
      version: "abc123",
      checksum: CHECKSUM,
    });
    expect(updater.set).not.toHaveBeenCalled();
    expect(updater.next).toHaveBeenCalledWith({ id: "bundle-1" });
    expect(JSON.parse(localStorage.getItem("space-truck-ota-pending") ?? "{}")).toEqual({
      id: "bundle-1",
      version: "abc123",
    });
    expect(appPlugin.addListener).toHaveBeenCalledWith("appStateChange", expect.any(Function));
  });

  it("na abertura seguinte aplica o pacote pendente antes de procurar outro", async () => {
    localStorage.setItem(
      "space-truck-ota-pending",
      JSON.stringify({ id: "bundle-1", version: "abc123" }),
    );
    updater.list.mockResolvedValueOnce({
      bundles: [{ id: "bundle-1", version: "abc123", status: "pending" }],
    });
    await initOtaUpdates();
    expect(updater.set).toHaveBeenCalledWith({ id: "bundle-1" });
    expect(updater.download).not.toHaveBeenCalled();
  });

  it("reaproveita pacote já baixado sem baixar de novo", async () => {
    updater.list.mockResolvedValueOnce({
      bundles: [{ id: "bundle-9", version: "abc123", status: "pending" }],
    });
    await initOtaUpdates();
    await vi.waitFor(() => expect(updater.next).toHaveBeenCalledWith({ id: "bundle-9" }));
    expect(updater.download).not.toHaveBeenCalled();
  });

  it("registra o resultado da checagem pra diagnóstico", async () => {
    await initOtaUpdates();
    await vi.waitFor(() =>
      expect(localStorage.getItem("space-truck-ota-status")).not.toBeNull(),
    );
    const status = JSON.parse(localStorage.getItem("space-truck-ota-status") ?? "{}");
    expect(status.result).toBe("baixado-aguardando-aplicar");
    expect(status.version).toBe("abc123");
  });

  it("readOtaStatus lê o registro e ignora lixo", () => {
    expect(readOtaStatus()).toBeNull();
    localStorage.setItem("space-truck-ota-status", "não é json");
    expect(readOtaStatus()).toBeNull();
    localStorage.setItem(
      "space-truck-ota-status",
      JSON.stringify({ at: 123, result: "atualizado", version: "abc123" }),
    );
    expect(readOtaStatus()).toEqual({ at: 123, result: "atualizado", version: "abc123" });
  });

  it("falha de rede registra o erro e não baixa nada", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("sem rede");
      }),
    );
    await initOtaUpdates();
    await vi.waitFor(() =>
      expect(localStorage.getItem("space-truck-ota-status")).not.toBeNull(),
    );
    const status = JSON.parse(localStorage.getItem("space-truck-ota-status") ?? "{}");
    expect(status.result).toBe("falha");
    expect(status.error).toBe("sem rede");
    expect(updater.download).not.toHaveBeenCalled();
  });

  it("manifesto indisponível registra e tenta depois", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })));
    await initOtaUpdates();
    await vi.waitFor(() =>
      expect(localStorage.getItem("space-truck-ota-status")).not.toBeNull(),
    );
    const status = JSON.parse(localStorage.getItem("space-truck-ota-status") ?? "{}");
    expect(status.result).toBe("manifesto-indisponivel");
    expect(updater.download).not.toHaveBeenCalled();
  });

  it("já na versão do manifesto registra atualizado e não baixa", async () => {
    updater.current.mockResolvedValueOnce({
      bundle: { id: "b1", version: "abc123", downloaded: "", checksum: "", status: "success" },
      native: "1.1",
    });
    await initOtaUpdates();
    await vi.waitFor(() =>
      expect(localStorage.getItem("space-truck-ota-status")).not.toBeNull(),
    );
    const status = JSON.parse(localStorage.getItem("space-truck-ota-status") ?? "{}");
    expect(status.result).toBe("atualizado");
    expect(updater.download).not.toHaveBeenCalled();
  });

  it("download com status de erro registra e não registra next()", async () => {
    updater.download.mockResolvedValueOnce({
      id: "bundle-erro",
      version: "abc123",
      downloaded: "",
      checksum: "",
      status: "error",
    });
    await initOtaUpdates();
    await vi.waitFor(() =>
      expect(localStorage.getItem("space-truck-ota-status")).not.toBeNull(),
    );
    const status = JSON.parse(localStorage.getItem("space-truck-ota-status") ?? "{}");
    expect(status.result).toBe("download-erro");
    expect(updater.next).not.toHaveBeenCalled();
  });

  it("confirma saúde só quando a interface chama confirmOtaAppReady", async () => {
    await initOtaUpdates();
    expect(updater.notifyAppReady).not.toHaveBeenCalled();
    await confirmOtaAppReady();
    expect(updater.notifyAppReady).toHaveBeenCalledOnce();
  });
});

// Cobertura do fluxo OTA: download, next(), reaproveitamento e falhas.
