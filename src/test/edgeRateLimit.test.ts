import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ANONYMOUS_BUCKET_USER_ID,
  DAILY_LIMIT_ANONYMOUS_PER_FUNCTION,
  DAILY_LIMIT_PER_USER_PER_FUNCTION,
  DAILY_LIMIT_SUPPORT_PER_USER,
  buildRateLimitMessage,
  checkEdgeFunctionRateLimit,
  enforceEdgeFunctionRateLimit,
  parseRateLimitRpcResult,
  resolveRateLimitBucket,
} from "../../supabase/functions/_shared/rateLimit";

describe("edge rate limit", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("limite por usuário é 100 por dia por função (valor provisório)", () => {
    expect(DAILY_LIMIT_PER_USER_PER_FUNCTION).toBe(100);
  });

  it("balde anônimo é bem mais restrito que o limite por usuário", () => {
    expect(DAILY_LIMIT_ANONYMOUS_PER_FUNCTION).toBe(20);
    expect(DAILY_LIMIT_ANONYMOUS_PER_FUNCTION).toBeLessThan(
      DAILY_LIMIT_PER_USER_PER_FUNCTION,
  DAILY_LIMIT_SUPPORT_PER_USER,
    );
    expect(ANONYMOUS_BUCKET_USER_ID).toBe(
      "00000000-0000-0000-0000-000000000000",
    );
  });

  it("usuário autenticado usa o próprio balde com limite 100", () => {
    expect(resolveRateLimitBucket("user-1")).toEqual({
      bucketUserId: "user-1",
      limit: 100,
    });
  });

  it("atendimento tem teto menor: cada chamada vira e-mail", () => {
    expect(DAILY_LIMIT_SUPPORT_PER_USER).toBe(10);
    expect(
      resolveRateLimitBucket("user-1", DAILY_LIMIT_SUPPORT_PER_USER),
    ).toEqual({ bucketUserId: "user-1", limit: 10 });
    expect(buildRateLimitMessage("send-contact-email", 10)).toContain(
      "mensagens de atendimento",
    );
  });

  it("chamada sem usuário cai no balde anônimo compartilhado", () => {
    expect(resolveRateLimitBucket(null)).toEqual({
      bucketUserId: ANONYMOUS_BUCKET_USER_ID,
      limit: 20,
    });
    expect(resolveRateLimitBucket(undefined)).toEqual({
      bucketUserId: ANONYMOUS_BUCKET_USER_ID,
      limit: 20,
    });
  });

  it("mensagem de limite fala a língua do caminhoneiro e cita o limite", () => {
    const routeMessage = buildRateLimitMessage("calculate-route", 100);
    expect(routeMessage).toContain("cálculo de rota");
    expect(routeMessage).toContain("100");
    // O dia do contador é UTC: zera 21h de Brasília, não meia-noite local.
    expect(routeMessage).toContain("21h (horário de Brasília)");
    expect(routeMessage).not.toContain("amanhã");
    expect(routeMessage).not.toContain("meia-noite");

    const tollMessage = buildRateLimitMessage("calculate-toll", 100);
    expect(tollMessage).toContain("cálculo de pedágio");
    expect(tollMessage).not.toContain("cálculo de rota");
  });

  it("lê o retorno da RPC como array (PostgREST) ou objeto único", () => {
    expect(
      parseRateLimitRpcResult([
        { allowed: true, current_count: 3, limit_value: 100 },
      ]),
    ).toEqual({ allowed: true, currentCount: 3, limit: 100 });

    expect(
      parseRateLimitRpcResult({
        allowed: false,
        current_count: 101,
        limit_value: 100,
      }),
    ).toEqual({ allowed: false, currentCount: 101, limit: 100 });
  });

  it("retorno inesperado da RPC não é tratado como válido", () => {
    expect(parseRateLimitRpcResult(null)).toBeNull();
    expect(parseRateLimitRpcResult([])).toBeNull();
    expect(parseRateLimitRpcResult({ allowed: true })).toBeNull();
    expect(
      parseRateLimitRpcResult({
        allowed: "sim",
        current_count: 1,
        limit_value: 100,
      }),
    ).toBeNull();
  });

  it("libera quando a RPC diz que está dentro do limite", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ allowed: true, current_count: 3, limit_value: 100 }],
      error: null,
    });

    const result = await checkEdgeFunctionRateLimit(
      { rpc },
      "calculate-route",
      "user-1",
    );

    expect(result).toEqual({
      allowed: true,
      currentCount: 3,
      limit: 100,
      userId: "user-1",
    });
    expect(rpc).toHaveBeenCalledWith("check_edge_function_rate_limit", {
      p_function_name: "calculate-route",
      p_user_id: "user-1",
      p_limit: 100,
    });
  });

  it("nega quando a RPC diz que estourou o limite", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ allowed: false, current_count: 101, limit_value: 100 }],
      error: null,
    });

    const result = await checkEdgeFunctionRateLimit(
      { rpc },
      "calculate-route",
      "user-1",
    );

    expect(result.allowed).toBe(false);
    expect(result.currentCount).toBe(101);
  });

  it("chamada anônima usa o balde compartilhado com limite 20", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ allowed: true, current_count: 1, limit_value: 20 }],
      error: null,
    });

    const result = await checkEdgeFunctionRateLimit(
      { rpc },
      "calculate-toll",
      null,
    );

    expect(result.allowed).toBe(true);
    expect(rpc).toHaveBeenCalledWith("check_edge_function_rate_limit", {
      p_function_name: "calculate-toll",
      p_user_id: ANONYMOUS_BUCKET_USER_ID,
      p_limit: 20,
    });
  });

  it("fail-open: erro da RPC libera a chamada em vez de travar o app", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "banco fora do ar" },
    });

    const result = await checkEdgeFunctionRateLimit(
      { rpc },
      "calculate-route",
      "user-1",
    );

    expect(result.allowed).toBe(true);
    expect(result.currentCount).toBeNull();
  });

  it("fail-open: exceção na RPC libera a chamada em vez de travar o app", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const rpc = vi.fn().mockRejectedValue(new Error("rede caiu"));

    const result = await checkEdgeFunctionRateLimit(
      { rpc },
      "calculate-route",
      "user-1",
    );

    expect(result.allowed).toBe(true);
    expect(result.currentCount).toBeNull();
  });

  describe("enforceEdgeFunctionRateLimit", () => {
    function makeEnforceOptions(overrides: Record<string, unknown> = {}) {
      const rpc = vi.fn().mockResolvedValue({
        data: [{ allowed: true, current_count: 1, limit_value: 100 }],
        error: null,
      });
      const getUserId = vi.fn().mockResolvedValue("user-1");
      const createClient = vi.fn().mockReturnValue({ getUserId, rpc });
      const buildExceededResponse = vi.fn(
        (message: string) =>
          ({ status: 429, message }) as unknown as Response,
      );
      const request = {
        headers: { get: () => null },
      } as unknown as Request;
      return {
        options: {
          request,
          functionName: "calculate-route",
          supabaseUrl: "https://example.supabase.co",
          supabaseAnonKey: "anon-key",
          createClient,
          buildExceededResponse,
          ...overrides,
        },
        rpc,
        getUserId,
        createClient,
        buildExceededResponse,
      };
    }

    it("libera quando está dentro do limite", async () => {
      const { options, rpc } = makeEnforceOptions();

      const result = await enforceEdgeFunctionRateLimit(options);

      expect(result).toBeNull();
      expect(rpc).toHaveBeenCalledWith("check_edge_function_rate_limit", {
        p_function_name: "calculate-route",
        p_user_id: "user-1",
        p_limit: 100,
      });
    });

    it("devolve 429 quando estourou o limite", async () => {
      const { options, rpc, buildExceededResponse } = makeEnforceOptions();
      rpc.mockResolvedValue({
        data: [{ allowed: false, current_count: 101, limit_value: 100 }],
        error: null,
      });

      const result = await enforceEdgeFunctionRateLimit(options);

      expect(result?.status).toBe(429);
      expect(buildExceededResponse).toHaveBeenCalledWith(
        expect.stringContaining("100"),
      );
    });

    it("fail-open sem variáveis de ambiente", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { options, createClient } = makeEnforceOptions({
        supabaseUrl: undefined,
      });

      const result = await enforceEdgeFunctionRateLimit(options);

      expect(result).toBeNull();
      expect(createClient).not.toHaveBeenCalled();
    });

    it("usuário não identificável cai no balde anônimo", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { options, rpc, getUserId } = makeEnforceOptions();
      getUserId.mockRejectedValue(new Error("sessão inválida"));

      const result = await enforceEdgeFunctionRateLimit(options);

      expect(result).toBeNull();
      expect(rpc).toHaveBeenCalledWith("check_edge_function_rate_limit", {
        p_function_name: "calculate-route",
        p_user_id: ANONYMOUS_BUCKET_USER_ID,
        p_limit: 20,
      });
    });

    it("fail-open quando a RPC falha", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { options, rpc } = makeEnforceOptions();
      rpc.mockResolvedValue({
        data: null,
        error: { message: "banco fora do ar" },
      });

      const result = await enforceEdgeFunctionRateLimit(options);

      expect(result).toBeNull();
    });
  });
});
