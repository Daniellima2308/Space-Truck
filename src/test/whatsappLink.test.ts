import { beforeEach, describe, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import {
  createWhatsAppLinkCode,
  fetchWhatsAppLinkStatus,
  revokeWhatsAppLink,
  whatsappLinkUrl,
} from "@/features/whatsapp/whatsappLink";
describe("whatsappLink", () => {
  beforeEach(() => rpc.mockReset());
  it("status mascarado, código e revogação via RPC", async () => {
    rpc.mockResolvedValueOnce({ data: [{ linked: true, phone_masked: "+55 ** *****-1396", verified_at: "2026-12-19" }], error: null });
    await expect(fetchWhatsAppLinkStatus()).resolves.toEqual({ linked: true, phoneMasked: "+55 ** *****-1396", verifiedAt: "2026-12-19" });
    rpc.mockResolvedValueOnce({ data: [{ code: "123456", expires_at: "2026-12-19" }], error: null });
    await expect(createWhatsAppLinkCode()).resolves.toEqual({ code: "123456", expiresAt: "2026-12-19" });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(revokeWhatsAppLink()).resolves.toBeUndefined();
    expect(rpc.mock.calls.map((c) => c[0])).toEqual([
      "get_my_whatsapp_link", "create_whatsapp_link_code", "revoke_whatsapp_link",
    ]);
  });
  it("erro e código inválido não passam", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error("x") });
    await expect(fetchWhatsAppLinkStatus()).rejects.toThrow();
    rpc.mockResolvedValueOnce({ data: [{ code: "abc", expires_at: "" }], error: null });
    await expect(createWhatsAppLinkCode()).rejects.toThrow();
    expect(whatsappLinkUrl("123456")).toContain("VINCULAR%20123456");
  });
});
