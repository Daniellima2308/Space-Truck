import { describe, expect, it } from "vitest";
import { alertExpiresAt, isAlertExpired, shouldCloseAlert } from "./alerts";
import { SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT } from "./constants";
import type { SpacePxAlert } from "./types";

const CREATED = "2026-12-10T10:00:00.000Z";

function alert(overrides: Partial<SpacePxAlert> = {}): SpacePxAlert {
  return {
    id: "alert-1",
    author_id: "user-1",
    type: "policia",
    route: "BR-101",
    city: "Osório",
    latitude: null,
    longitude: null,
    location_label: null,
    status: "ativo",
    created_at: CREATED,
    expires_at: null,
    last_confirmed_at: null,
    ...overrides,
  };
}

describe("alertExpiresAt", () => {
  it("polícia expira em 2h", () => {
    expect(alertExpiresAt("policia", CREATED).toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });

  it("fila expira em 1h", () => {
    expect(alertExpiresAt("fila", CREATED).toISOString()).toBe("2026-12-10T11:00:00.000Z");
  });

  it("buraco expira em 24h", () => {
    expect(alertExpiresAt("buraco", CREATED).toISOString()).toBe("2026-12-11T10:00:00.000Z");
  });

  it("assalto expira em 4h", () => {
    expect(alertExpiresAt("assalto", CREATED).toISOString()).toBe("2026-12-10T14:00:00.000Z");
  });

  it("outro expira em 2h", () => {
    expect(alertExpiresAt("outro", CREATED).toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });

  it("aceita Date além de string ISO", () => {
    expect(alertExpiresAt("fila", new Date(CREATED)).toISOString()).toBe("2026-12-10T11:00:00.000Z");
  });

  it("confirmação recente reinicia o relógio a partir dela", () => {
    expect(alertExpiresAt("policia", CREATED, "2026-12-10T11:30:00.000Z").toISOString()).toBe(
      "2026-12-10T13:30:00.000Z",
    );
  });

  it("confirmação mais antiga que a criação não volta o relógio", () => {
    expect(alertExpiresAt("policia", CREATED, "2026-12-10T09:00:00.000Z").toISOString()).toBe(
      "2026-12-10T12:00:00.000Z",
    );
  });
});

describe("isAlertExpired", () => {
  it("aviso ativo e recente não expirou", () => {
    expect(isAlertExpired(alert(), new Date("2026-12-10T11:00:00.000Z"))).toBe(false);
  });

  it("aviso ativo expira no horário calculado", () => {
    expect(isAlertExpired(alert(), new Date("2026-12-10T11:59:59.999Z"))).toBe(false);
    expect(isAlertExpired(alert(), new Date("2026-12-10T12:00:00.000Z"))).toBe(true);
  });

  it("status expirado vale mesmo antes do horário calculado", () => {
    expect(
      isAlertExpired(alert({ status: "expirado" }), new Date("2026-12-10T10:30:00.000Z")),
    ).toBe(true);
  });

  it("status encerrado não conta como expirado", () => {
    expect(
      isAlertExpired(alert({ status: "encerrado" }), new Date("2026-12-11T10:00:00.000Z")),
    ).toBe(false);
  });

  it("expires_at gravado tem prioridade sobre o cálculo por tipo", () => {
    const withExpiry = alert({ expires_at: "2026-12-10T18:00:00.000Z" });
    expect(isAlertExpired(withExpiry, new Date("2026-12-10T12:00:00.000Z"))).toBe(false);
    expect(isAlertExpired(withExpiry, new Date("2026-12-10T18:00:00.000Z"))).toBe(true);
  });

  it("confirmação recente mantém o aviso vivo após o horário de criação", () => {
    // Criado às 10h (polícia expira em 2h), confirmado às 11h30: às 12h
    // o aviso ainda vale, porque o relógio recomeçou na confirmação.
    const confirmed = alert({ last_confirmed_at: "2026-12-10T11:30:00.000Z" });
    expect(isAlertExpired(confirmed, new Date("2026-12-10T12:00:00.000Z"))).toBe(false);
    expect(isAlertExpired(confirmed, new Date("2026-12-10T13:29:59.999Z"))).toBe(false);
    expect(isAlertExpired(confirmed, new Date("2026-12-10T13:30:00.000Z"))).toBe(true);
  });

  it("sem confirmação, expira no horário calculado da criação", () => {
    expect(isAlertExpired(alert(), new Date("2026-12-10T12:00:00.000Z"))).toBe(true);
  });
});

describe("shouldCloseAlert", () => {
  it("encerra com 3 'Já saiu' e nenhum 'Ainda tá lá'", () => {
    expect(shouldCloseAlert(0, SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT)).toBe(true);
  });

  it("não encerra com menos de 3 'Já saiu'", () => {
    expect(shouldCloseAlert(0, SPACE_PX_ALERT_CLOSE_JA_SAIU_COUNT - 1)).toBe(false);
  });

  it("não encerra quando 'Ainda tá lá' supera 'Já saiu'", () => {
    expect(shouldCloseAlert(5, 3)).toBe(false);
  });

  it("encerra quando 'Já saiu' supera 'Ainda tá lá' e bate o mínimo", () => {
    expect(shouldCloseAlert(2, 4)).toBe(true);
  });

  it("não encerra empatado, mesmo batendo o mínimo", () => {
    expect(shouldCloseAlert(3, 3)).toBe(false);
  });
});
