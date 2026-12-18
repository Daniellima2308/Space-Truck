import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: rpcMock },
}));

import {
  flushPendingSignupMarks,
  getMyWaitlistGift,
  readPendingSignupMarks,
  readSignupMarksFromSearch,
  maskEmail,
  referralLink,
  referralShareText,
  sanitizeMark,
  sanitizeReferralCode,
  signupMarksMetadata,
  storePendingSignupMarks,
} from "@/features/access/waitlistGift";

describe("waitlistGift marks", () => {
  beforeEach(() => {
    window.localStorage.clear();
    rpcMock.mockReset();
  });

  it("lê origem, palavra, post e indicação do link do Instagram", () => {
    expect(
      readSignupMarksFromSearch("?origem=instagram&palavra=bino&post=reel-lancamento&ref=BINO-7K2QX9"),
    ).toEqual({
      origin: "instagram",
      keyword: "bino",
      post: "reel-lancamento",
      referralCode: "BINO-7K2QX9",
    });
  });

  it("sanitiza marca e recusa código de indicação fora do formato", () => {
    expect(sanitizeMark("BINO!! <script>")).toBe("binoscript");
    expect(sanitizeMark("")).toBeUndefined();
    expect(sanitizeReferralCode("bino-7k2qx9")).toBe("BINO-7K2QX9");
    expect(sanitizeReferralCode("QUALQUER")).toBeUndefined();
    expect(readSignupMarksFromSearch("?ref=../../etc").referralCode).toBeUndefined();
  });

  it("metadata do signUp só leva marca presente", () => {
    expect(signupMarksMetadata({ origin: "instagram", keyword: "fila" })).toEqual({
      signup_origin: "instagram",
      signup_keyword: "fila",
    });
    expect(signupMarksMetadata({})).toEqual({});
  });

  it("marca pendente do Google expira em 30 minutos", () => {
    const now = Date.now();
    storePendingSignupMarks({ origin: "instagram", keyword: "acesso" }, now);
    expect(readPendingSignupMarks(now + 60_000)).toEqual({ origin: "instagram", keyword: "acesso" });
    expect(readPendingSignupMarks(now + 31 * 60_000)).toBeNull();
  });

  it("flush reivindica no banco e só apaga depois da confirmação", async () => {
    storePendingSignupMarks({ referralCode: "BINO-7K2QX9", origin: "indicacao" });
    rpcMock.mockResolvedValue({ data: true, error: null });
    await expect(flushPendingSignupMarks()).resolves.toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("claim_signup_marks", {
      p_referral_code: "BINO-7K2QX9",
      p_signup_origin: "indicacao",
      p_signup_keyword: null,
      p_signup_post: null,
    });
    expect(readPendingSignupMarks()).toBeNull();
  });

  it("flush mantém a marca se o banco ainda não responde", async () => {
    storePendingSignupMarks({ origin: "instagram" });
    rpcMock.mockResolvedValue({ data: null, error: { message: "function does not exist" } });
    await expect(flushPendingSignupMarks()).resolves.toBe(false);
    expect(readPendingSignupMarks()).toEqual({ origin: "instagram" });
  });
});

describe("getMyWaitlistGift", () => {
  beforeEach(() => rpcMock.mockReset());

  it("mapeia posição fixa, mês grátis e origem do banco", async () => {
    rpcMock.mockResolvedValue({
      data: [
        {
          queue_position: 42,
          referral_code: "BINO-7K2QX9",
          confirmed_referrals: 3,
          free_month_earned: true,
          signup_origin: "instagram",
          signup_keyword: "bino",
        },
      ],
      error: null,
    });
    await expect(getMyWaitlistGift()).resolves.toEqual({
      queuePosition: 42,
      referralCode: "BINO-7K2QX9",
      confirmedReferrals: 3,
      freeMonthEarned: true,
      signupOrigin: "instagram",
      signupKeyword: "bino",
    });
  });

  it("sem RPC aplicada devolve null, nunca número inventado", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "function does not exist" } });
    await expect(getMyWaitlistGift()).resolves.toBeNull();
    rpcMock.mockResolvedValue({ data: [], error: null });
    await expect(getMyWaitlistGift()).resolves.toBeNull();
  });

  it("link pessoal é curto e mensagem pronta vende a calculadora, sem recompensa", () => {
    expect(referralLink("BINO-7K2QX9", "https://spacetruckapp.com")).toBe(
      "https://spacetruckapp.com/i/7K2QX9",
    );
    expect(referralShareText()).toContain("calculadora de frete");
    expect(referralShareText()).not.toMatch(/mês grátis|recompensa/i);
    expect(maskEmail("daniel@gmail.com")).toBe("d***@gmail.com");
    expect(maskEmail(null)).toBeNull();
  });
});

describe("waitlistGift bordas", () => {
  beforeEach(() => { window.localStorage.clear(); rpcMock.mockReset(); });
  it("rejeita marca pendente inválida e e-mail inválido", () => {
    window.localStorage.setItem("space-truck:signup-marks-pending", "{quebrado");
    expect(readPendingSignupMarks()).toBeNull();
    expect(maskEmail("sem-arroba")).toBeNull();
    expect(sanitizeReferralCode(null)).toBeUndefined();
  });
  it("rejeita linha inválida do banco", async () => {
    rpcMock.mockResolvedValue({ data: [{ queue_position: -1, referral_code: "", confirmed_referrals: 0, free_month_earned: false, signup_origin: null, signup_keyword: null }], error: null });
    await expect(getMyWaitlistGift()).resolves.toBeNull();
  });
});
