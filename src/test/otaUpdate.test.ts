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
  next: vi.fn(async () => ({})),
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
  initOtaUpdates,
  parseOtaManifest,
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

  it("ignora a versão já ativa via OTA", () => {
    expect(shouldDownloadOta(validManifest, { ...device, currentVersion: "abc123" })).toBe(false);
  });
});

describe("initOtaUpdates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.isNative = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => validManifest })),
    );
  });

  it("na web não faz nada", async () => {
    native.isNative = false;
    await initOtaUpdates();
    expect(updater.notifyAppReady).not.toHaveBeenCalled();
  });

  it("confirma o pacote atual, baixa o novo com checksum e agenda pra próxima abertura", async () => {
    await initOtaUpdates();
    await vi.waitFor(() => expect(updater.next).toHaveBeenCalled());
    expect(updater.notifyAppReady).toHaveBeenCalledOnce();
    expect(updater.download).toHaveBeenCalledWith({
      url: validManifest.url,
      version: "abc123",
      checksum: CHECKSUM,
    });
    expect(updater.next).toHaveBeenCalledWith({ id: "bundle-1" });
    expect(appPlugin.addListener).toHaveBeenCalledWith("appStateChange", expect.any(Function));
  });
});
