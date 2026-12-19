import { describe, expect, it } from "vitest";
import { BILLING_ENABLED, LEGAL_MICRO, LEGAL_RESPONSAVEL, LEGAL_VERSION } from "@/lib/legalConfig";
import {
  buildLegalAcceptance,
  readPendingLegalAcceptance,
  storePendingLegalAcceptance,
} from "@/features/auth/legalAcceptance";

describe("legal v1.2", () => {
  it("fase pré-lançamento sem cobrança, responsável definido", () => {
    expect(BILLING_ENABLED).toBe(false);
    expect(LEGAL_VERSION).toBe("1.2");
    expect(LEGAL_RESPONSAVEL).toBe("Daniel Inácio de Lima");
    expect(LEGAL_MICRO.posCadastro).toContain("3 parceiros");
    expect(LEGAL_MICRO.posCadastro).toContain("sem fura-fila");
  });

  it("aceite registra versão, data/hora, origem e novidades", () => {
    const acceptance = buildLegalAcceptance(new Date("2026-12-18T20:00:00Z"), {
      origin: "instagram",
      marketingConsent: true,
    });
    expect(acceptance).toEqual({
      version: "1.2",
      accepted_at: "2026-12-18T20:00:00.000Z",
      origin: "instagram",
      marketing_consent: true,
    });
    storePendingLegalAcceptance(acceptance);
    expect(readPendingLegalAcceptance(Date.parse("2026-12-18T20:05:00Z"))).toEqual(acceptance);
  });
});
