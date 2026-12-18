import { afterEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => {
  const invokeMock = vi.fn();
  return { invokeMock };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: invokeMock,
    },
  },
}));

import { invokeEdgeFunction } from "@/lib/supabaseClient";

describe("invokeEdgeFunction", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("retorna os dados quando a edge responde com sucesso", async () => {
    invokeMock.mockResolvedValue({ data: { tollCost: 12.5 }, error: null });

    await expect(
      invokeEdgeFunction("calculate-toll", { originLat: 1 }),
    ).resolves.toEqual({ tollCost: 12.5 });
  });

  it("inclui o status HTTP quando a edge responde non-2xx", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: {
        name: "FunctionsHttpError",
        message: "Edge Function returned a non-2xx status code",
        context: { status: 429 },
      },
    });

    await expect(
      invokeEdgeFunction("calculate-route", { origin: "A" }),
    ).rejects.toThrow(
      "Falha ao acessar calculate-route: HTTP 429 (Edge Function returned a non-2xx status code)",
    );
  });

  it("inclui o detalhe do corpo da resposta (limite da quota)", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: {
        name: "FunctionsHttpError",
        message: "Edge Function returned a non-2xx status code",
        context: {
          status: 429,
          clone: () => ({
            text: async () =>
              JSON.stringify({
                error:
                  "Você atingiu o limite diário de cálculo de rota (20 por dia). O limite zera às 21h (horário de Brasília).",
              }),
          }),
        },
      },
    });

    await expect(
      invokeEdgeFunction("calculate-route", { origin: "A" }),
    ).rejects.toThrow("(20 por dia)");
  });

  it("usa o corpo em texto puro quando não é JSON", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: {
        name: "FunctionsHttpError",
        message: "Edge Function returned a non-2xx status code",
        context: { status: 500, text: async () => "falha interna da edge" },
      },
    });

    await expect(
      invokeEdgeFunction("calculate-route", { origin: "A" }),
    ).rejects.toThrow("falha interna da edge");
  });

  it("sem detalhe no corpo mantém só o status", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: {
        name: "FunctionsHttpError",
        message: "Edge Function returned a non-2xx status code",
        context: {
          status: 429,
          clone: () => ({ text: async () => JSON.stringify({}) }),
        },
      },
    });

    await expect(
      invokeEdgeFunction("calculate-route", { origin: "A" }),
    ).rejects.toThrow(
      "Falha ao acessar calculate-route: HTTP 429 (Edge Function returned a non-2xx status code)",
    );
  });

  it("mantém a mensagem original quando não há status HTTP", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: new Error("rede caiu"),
    });

    await expect(
      invokeEdgeFunction("calculate-route", { origin: "A" }),
    ).rejects.toThrow("Falha ao acessar calculate-route: rede caiu");
  });
});
