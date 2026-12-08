import { describe, expect, it } from "vitest";
import {
  OPERATION_UNCONFIRMED,
  confirmOperationalWrite,
  operationalFailureToast,
} from "@/lib/operationalFeedback";

describe("confirmOperationalWrite", () => {
  it("resolve quando exatamente uma linha é confirmada", async () => {
    await expect(
      confirmOperationalWrite(
        Promise.resolve({ data: [{ id: "row-1" }], error: null }),
      ),
    ).resolves.toBeUndefined();
  });

  it("rejeita quando o Supabase devolve erro", async () => {
    await expect(
      confirmOperationalWrite(
        Promise.resolve({ data: null, error: { message: "RLS bloqueou" } }),
      ),
    ).rejects.toThrow(OPERATION_UNCONFIRMED);
  });

  it("rejeita quando nenhuma linha é afetada", async () => {
    await expect(
      confirmOperationalWrite(Promise.resolve({ data: [], error: null })),
    ).rejects.toThrow(OPERATION_UNCONFIRMED);
  });

  it("rejeita quando mais de uma linha é afetada", async () => {
    await expect(
      confirmOperationalWrite(
        Promise.resolve({ data: [{ id: "a" }, { id: "b" }], error: null }),
      ),
    ).rejects.toThrow(OPERATION_UNCONFIRMED);
  });

  it("rejeita quando a resposta não traz dados", async () => {
    await expect(
      confirmOperationalWrite(Promise.resolve({ data: null, error: null })),
    ).rejects.toThrow(OPERATION_UNCONFIRMED);
  });

  it("rejeita quando a requisição falha antes de responder", async () => {
    await expect(
      confirmOperationalWrite(Promise.reject(new Error("rede caiu"))),
    ).rejects.toThrow(OPERATION_UNCONFIRMED);
  });
});

describe("operationalFailureToast", () => {
  it("monta toast destrutivo com o título informado", () => {
    const result = operationalFailureToast("Não foi possível excluir a despesa");
    expect(result.title).toBe("Não foi possível excluir a despesa");
    expect(result.variant).toBe("destructive");
    expect(result.description).toBe(OPERATION_UNCONFIRMED);
  });
});
