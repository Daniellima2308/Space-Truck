import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";

const storage = vi.hoisted(() => ({
  upload: vi.fn(),
  download: vi.fn(),
  getPublicUrl: vi.fn((path: string) => ({ data: { publicUrl: "https://test.supabase.co/storage/v1/object/public/receipts/" + path } })),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => storage } },
}));
import { parseReceipt, persistReceipt, loadReceipt } from "@/lib/receiptStorage";

const owner = "account-a";
const image = "data:image/jpeg;base64,/9j/2Q==";
const path = owner + "/old.jpg";
const legacy = "https://test.supabase.co/storage/v1/object/public/receipts/" + path;

describe("comprovantes privados", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://test.supabase.co");
    vi.stubEnv("VITE_RECEIPT_REFERENCE_FORMAT", "legacy-url");
    vi.stubGlobal("crypto", webcrypto);
    storage.upload.mockReset().mockResolvedValue({ error: null });
    storage.download.mockReset();
    storage.getPublicUrl.mockClear();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("aceita URL legada e referência canônica da própria conta", () => {
    expect(parseReceipt(legacy, owner)).toEqual({ kind: "remote", path });
    expect(parseReceipt(path, owner)).toEqual({ kind: "remote", path });
    expect(parseReceipt(image, owner)).toMatchObject({ kind: "local", mime: "image/jpeg" });
  });
  it("rejeita outra conta, origem externa, URL assinada e caminho inválido", () => {
    for (const value of ["account-b/old.jpg", legacy + "?token=x", legacy.replace("test.supabase.co", "foreign.example"), owner + "/../old.jpg", "data:image/svg+xml;base64,AAAA"]) {
      expect(() => parseReceipt(value, owner)).toThrow("Não foi possível confirmar o comprovante");
    }
  });
  it("mantém o formato legado na ponte e converte para canônico no corte", async () => {
    expect(await persistReceipt(path, owner)).toBe(legacy);
    vi.stubEnv("VITE_RECEIPT_REFERENCE_FORMAT", "canonical");
    expect(await persistReceipt(legacy, owner)).toBe(path);
    expect(storage.upload).not.toHaveBeenCalled();
  });
  it("envia bytes por conteúdo estável e nunca sobrescreve outro objeto", async () => {
    vi.stubEnv("VITE_RECEIPT_REFERENCE_FORMAT", "canonical");
    const first = await persistReceipt(image, owner);
    expect(first).toMatch(/^account-a\/[a-f0-9]{64}\.jpg$/);
    expect(await persistReceipt(image, owner)).toBe(first);
    expect(storage.upload).toHaveBeenCalledWith(first, expect.any(Uint8Array), expect.objectContaining({ upsert: false, contentType: "image/jpeg" }));
  });
  it("reconcilia falha de upload apenas se os bytes forem iguais", async () => {
    vi.stubEnv("VITE_RECEIPT_REFERENCE_FORMAT", "canonical");
    storage.upload.mockResolvedValue({ error: { message: "duplicate" } });
    storage.download.mockResolvedValueOnce({ data: new Blob([new Uint8Array([255,216,255,217])], { type: "image/jpeg" }), error: null });
    expect(await persistReceipt(image, owner)).toMatch(/\.jpg$/);
    storage.download.mockResolvedValueOnce({ data: new Blob([new Uint8Array([1])], { type: "image/jpeg" }), error: null });
    await expect(persistReceipt(image, owner)).rejects.toThrow();
  });
  it("interrompe uma operação cancelada antes de upload", async () => {
    await expect(persistReceipt(image, owner, () => true)).rejects.toThrow();
    expect(storage.upload).not.toHaveBeenCalled();
  });
  it("lê via download autenticado, sem requisitar a URL pública", async () => {
    storage.download.mockResolvedValue({ data: new Blob(["bytes"], { type: "image/jpeg" }), error: null });
    const make = vi.fn(() => "blob:receipt");
    const revoke = vi.fn();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: make, revokeObjectURL: revoke }));
    const result = await loadReceipt(legacy, owner);
    expect(storage.download).toHaveBeenCalledWith(path);
    expect(result.src).toBe("blob:receipt");
    result.revoke();
    expect(revoke).toHaveBeenCalledWith("blob:receipt");
  });
});
