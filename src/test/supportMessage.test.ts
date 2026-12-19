import { describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}));

import { sendSupportMessage, supportResultToast } from "@/lib/supportMessage";

describe("sendSupportMessage", () => {
  it("notified true vira sucesso completo", async () => {
    invoke.mockResolvedValue({ data: { notified: true }, error: null });
    await expect(sendSupportMessage("Dúvida", " oi ")).resolves.toEqual({
      status: "notified",
    });
    expect(invoke).toHaveBeenCalledWith("send-contact-email", {
      body: { subject_type: "Dúvida", message: "oi" },
    });
  });

  it("notified false nomeia guardado sem aviso", async () => {
    invoke.mockResolvedValue({ data: { notified: false }, error: null });
    await expect(sendSupportMessage("Sugestão", "ideia")).resolves.toEqual({
      status: "stored_not_notified",
    });
  });

  it("erro HTTP vira falha pra preservar o rascunho", async () => {
    invoke.mockResolvedValue({ data: null, error: new Error("400") });
    const result = await sendSupportMessage("Dúvida", "x".repeat(5001));
    expect(result.status).toBe("failed");
  });
  it("toast distingue falha, guardado e avisado", () => {
    expect(supportResultToast({ status: "failed", message: "x" }, "Dúvida").failed).toBe(true);
    expect(supportResultToast({ status: "stored_not_notified" }, "Sugestão").description).toContain("guardada");
    expect(supportResultToast({ status: "notified" }, "Dúvida").description).toContain("responder");
  });
});
