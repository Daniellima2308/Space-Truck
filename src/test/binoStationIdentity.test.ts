import { describe, expect, it } from "vitest";

import {
  cleanStationCnpj,
  cleanStationLocation,
  roundStationCoordinate,
} from "../../supabase/functions/_shared/bino/stationIdentity";

// CNPJ válido de exemplo (dígitos verificadores conferidos).
const VALID_CNPJ = "11222333000181";

describe("cleanStationCnpj", () => {
  it("aceita CNPJ válido com ou sem pontuação e devolve só dígitos", () => {
    expect(cleanStationCnpj(VALID_CNPJ)).toBe(VALID_CNPJ);
    expect(cleanStationCnpj("11.222.333/0001-81")).toBe(VALID_CNPJ);
  });

  it("recusa dígito verificador errado, repetido e tamanho errado", () => {
    expect(cleanStationCnpj("11222333000182")).toBeNull();
    expect(cleanStationCnpj("11111111111111")).toBeNull();
    expect(cleanStationCnpj("1122233300018")).toBeNull();
    expect(cleanStationCnpj(null)).toBeNull();
    expect(cleanStationCnpj(11222333000181)).toBeNull();
  });
});

describe("cleanStationLocation", () => {
  const now = new Date("2026-12-25T15:00:00.000Z");
  const fresh = {
    latitude: -29.90063812,
    longitude: -50.22208634,
    heading: 181.6,
    accuracyMeters: 12,
    capturedAt: "2026-12-25T14:58:00.000Z",
  };

  it("arredonda para 4 casas e preserva o sentido", () => {
    expect(roundStationCoordinate(-29.90063812)).toBe(-29.9006);
    expect(
      cleanStationLocation(fresh, {
        launchDate: "2026-12-25",
        today: "2026-12-25",
        now,
      }),
    ).toEqual({
      latitude: -29.9006,
      longitude: -50.2221,
      heading: 182,
      capturedAt: "2026-12-25T14:58:00.000Z",
    });
  });

  it("lançamento retroativo nunca captura GPS", () => {
    expect(
      cleanStationLocation(fresh, {
        launchDate: "2026-12-24",
        today: "2026-12-25",
        now,
      }),
    ).toBeNull();
  });

  it("captura velha, imprecisa ou fora de faixa cai em silêncio", () => {
    const options = { launchDate: "2026-12-25", today: "2026-12-25", now };
    expect(
      cleanStationLocation(
        { ...fresh, capturedAt: "2026-12-25T14:00:00.000Z" },
        options,
      ),
    ).toBeNull();
    expect(
      cleanStationLocation({ ...fresh, accuracyMeters: 250 }, options),
    ).toBeNull();
    expect(cleanStationLocation({ ...fresh, latitude: 91 }, options)).toBeNull();
    expect(
      cleanStationLocation({ latitude: 0, longitude: 0, capturedAt: fresh.capturedAt }, options),
    ).toBeNull();
    expect(cleanStationLocation(null, options)).toBeNull();
  });

  it("sentido ausente ou inválido vira null sem derrubar a coordenada", () => {
    const options = { launchDate: "2026-12-25", today: "2026-12-25", now };
    expect(
      cleanStationLocation({ ...fresh, heading: undefined }, options)?.heading,
    ).toBeNull();
    expect(
      cleanStationLocation({ ...fresh, heading: 720 }, options)?.heading,
    ).toBeNull();
  });
});
