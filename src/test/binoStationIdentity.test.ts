import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { sanitizeText } from "../../supabase/functions/_shared/bino/rules";
import {
  attachStationIdentityToProposals,
  cleanReceiptIssuedAt,
  cleanStationCapture,
  cleanStationCnpj,
  cleanStationLocation,
  extractManualStationCnpj,
  hasExplicitFuelingNow,
  parseNfceIdentity,
  roundStationCoordinate,
  stationAccuracyBucket,
  stationHeadingSector,
} from "../../supabase/functions/_shared/bino/stationIdentity";
import {
  callBinoAudio,
  callBinoChatWithProposal,
  callBinoImage,
  captureStationLocationAtFlowStart,
  parseBinoProposal,
} from "@/lib/binoChat";

const profileMock = vi.hoisted(() => ({
  enabled: true,
  delayMs: 0,
  lastInvoke: null as null | { name: string; body: Record<string, unknown> },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: async (
        name: string,
        options: { body: Record<string, unknown> },
      ) => {
        profileMock.lastInvoke = { name, body: options.body };
        return {
          data: { ok: true, reply: "Anotei.", transcript: "abasteci agora" },
          error: null,
        };
      },
    },
    auth: {
      getUser: async () => ({ data: { user: { id: "user-1" } } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => {
            if (profileMock.delayMs > 0) {
              await new Promise((resolve) =>
                setTimeout(resolve, profileMock.delayMs)
              );
            }
            return {
              data: { station_mapping_enabled: profileMock.enabled },
            };
          },
        }),
      }),
    }),
  },
}));

// CNPJ válido de exemplo (dígitos verificadores conferidos).
const VALID_CNPJ = "11222333000181";

function nfceKey(cnpj = VALID_CNPJ): string {
  const base = `35` + `2612` + cnpj + `65` + `001` + `000000123` + `1` +
    `12345678`;
  let sum = 0;
  let weight = 2;
  for (let index = base.length - 1; index >= 0; index -= 1) {
    sum += Number(base[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return base + String(rest === 0 || rest === 1 ? 0 : 11 - rest);
}

type BinoProposal = {
  kind: string;
  idempotencyKey: string;
  tripId: string;
  tripLabel: string;
  value: number;
  station?: string;
  liters?: number;
  fullTank?: boolean;
  kmCurrent?: number;
  category?: string;
  date: string;
  stationCnpj?: string;
  cnpjSource?: "nfce_qr" | "receipt_image" | "manual";
  receiptIssuedAt?: string;
  explicitNow?: boolean;
  stationLocation?: typeof captureShape;
};
const captureShape = {
  latitude: 0,
  longitude: 0,
  heading: null as number | null,
  speedMps: null as number | null,
  accuracyMeters: 0,
  capturedAt: "",
};

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
function fuelingProposal(
  overrides: Partial<BinoProposal> = {},
): BinoProposal {
  return {
    kind: "abastecimento",
    idempotencyKey: "22222222-2222-4222-8222-222222222222",
    tripId: TRIP_ID,
    tripLabel: "Osório → São Paulo",
    value: 500,
    station: "Posto Exemplo",
    liters: 80,
    fullTank: true,
    kmCurrent: 100_000,
    date: "2026-12-25",
    ...overrides,
  };
}

describe("cleanStationCnpj", () => {
  it("aceita CNPJ válido com ou sem pontuação e devolve só dígitos", () => {
    expect(cleanStationCnpj(VALID_CNPJ)).toBe(VALID_CNPJ);
    expect(cleanStationCnpj("11.222.333/0001-81")).toBe(VALID_CNPJ);
  });

  it("recusa dígito verificador errado, repetido e tamanho errado", () => {
    expect(cleanStationCnpj("11222333000182")).toBeNull();
    expect(cleanStationCnpj("11111111111111")).toBeNull();
    expect(cleanStationCnpj("00000000000000")).toBeNull();
    expect(cleanStationCnpj("1122233300018")).toBeNull();
    expect(cleanStationCnpj(null)).toBeNull();
    expect(cleanStationCnpj(11222333000181)).toBeNull();
  });
});

describe("origem do CNPJ", () => {
  it("QR ou chave NFC-e é determinístico e a chave não é guardada", () => {
    const key = nfceKey();
    const fromUrl = parseNfceIdentity(
      `https://www.nfce.fazenda.sp.gov.br/qrcode?p=${key}|2|1|1|abc`,
    );
    expect(fromUrl).toEqual({
      stationCnpj: VALID_CNPJ,
      cnpjSource: "nfce_qr",
    });
    expect(JSON.stringify(fromUrl)).not.toContain(key);
    const grouped = key.replace(/(\d{4})(?=\d)/g, "$1 ");
    expect(parseNfceIdentity(grouped)?.stationCnpj).toBe(VALID_CNPJ);
  });

  it("chave com verificador errado ou CNPJ inválido não entra", () => {
    const key = nfceKey();
    const broken = key.slice(0, 43) + String((Number(key[43]) + 1) % 10);
    expect(parseNfceIdentity(broken)).toBeNull();
    expect(parseNfceIdentity(nfceKey("11111111111111"))).toBeNull();
    expect(parseNfceIdentity("sem chave aqui")).toBeNull();
  });

  it("CNPJ digitado pelo motorista entra como manual, inválido não", () => {
    expect(extractManualStationCnpj("o cnpj é 11.222.333/0001-81")).toEqual({
      stationCnpj: VALID_CNPJ,
      cnpjSource: "manual",
    });
    expect(extractManualStationCnpj("cnpj 11222333000182")).toBeNull();
  });

});

describe("cleanStationLocation", () => {
  const now = new Date("2026-12-25T15:00:00.000Z");
  const fresh = {
    latitude: -29.90063812,
    longitude: -50.22208634,
    heading: 181.6,
    speedMps: 8,
    accuracyMeters: 12,
    capturedAt: "2026-12-25T14:58:00.000Z",
  };
  const explicit = {
    launchDate: "2026-12-25",
    today: "2026-12-25",
    now,
    explicitNow: true,
  };

  it("arredonda para 4 casas, faixa de precisão e setor de rumo", () => {
    expect(roundStationCoordinate(-29.90063812)).toBe(-29.9006);
    expect(cleanStationLocation(fresh, explicit)).toEqual({
      latitude: -29.9006,
      longitude: -50.2221,
      headingSector: 8,
      accuracyBucket: "11_25",
      capturedAt: "2026-12-25T14:58:00.000Z",
      eligibility: "explicit_now",
    });
  });

  it("retroativo de outro dia nunca captura GPS", () => {
    expect(
      cleanStationLocation(fresh, { ...explicit, launchDate: "2026-12-24" }),
    ).toBeNull();
  });

  it("mesmo dia, manhã para noite, não casa: GPS nulo", () => {
    // Comprovante das 08h, captura às 21h do mesmo dia.
    const night = {
      ...fresh,
      capturedAt: "2026-12-25T23:58:00.000Z",
    };
    expect(
      cleanStationLocation(night, {
        launchDate: "2026-12-25",
        today: "2026-12-25",
        now: new Date("2026-12-26T00:00:00.000Z"),
        receiptIssuedAt: "2026-12-25T11:00:00.000Z",
      }),
    ).toBeNull();
  });

  it("janela de 30 minutos do comprovante libera sem frase explícita", () => {
    expect(
      cleanStationLocation(fresh, {
        launchDate: "2026-12-25",
        today: "2026-12-25",
        now,
        receiptIssuedAt: "2026-12-25T14:35:00.000Z",
      })?.eligibility,
    ).toBe("receipt_window");
    expect(
      cleanStationLocation(fresh, {
        launchDate: "2026-12-25",
        today: "2026-12-25",
        now,
        receiptIssuedAt: "2026-12-25T14:20:00.000Z",
      }),
    ).toBeNull();
  });

  it("fuso UTC-4 e UTC-5 do comprovante normaliza para o instante", () => {
    const issuedMinus4 = cleanReceiptIssuedAt(
      "2026-12-25T10:50:00-04:00",
      now,
    );
    const issuedMinus5 = cleanReceiptIssuedAt(
      "2026-12-25T09:50:00-05:00",
      now,
    );
    expect(issuedMinus4).toBe("2026-12-25T14:50:00.000Z");
    expect(issuedMinus5).toBe("2026-12-25T14:50:00.000Z");
    for (const receiptIssuedAt of [issuedMinus4, issuedMinus5]) {
      expect(
        cleanStationLocation(fresh, {
          launchDate: "2026-12-25",
          today: "2026-12-25",
          now,
          receiptIssuedAt,
        })?.eligibility,
      ).toBe("receipt_window");
    }
    // Sem fuso legível, a janela não libera.
    expect(cleanReceiptIssuedAt("2026-12-25T11:50:00", now)).toBeNull();
    // Round trip: a forma normalizada com fração de segundo
    // precisa passar na revalidação da confirmação.
    expect(cleanReceiptIssuedAt("2026-12-25T14:50:00.000Z", now))
      .toBe("2026-12-25T14:50:00.000Z");
  });

  it("meia-noite: emissão antes da virada e captura depois casam", () => {
    // Emissão 23h50 em UTC-4 (00h50 em São Paulo do dia seguinte),
    // captura 01h05 de São Paulo: 15 minutos entre os instantes.
    const receiptIssuedAt = cleanReceiptIssuedAt(
      "2026-12-25T23:50:00-04:00",
      new Date("2026-12-26T04:10:00.000Z"),
    );
    expect(
      cleanStationLocation(
        { ...fresh, capturedAt: "2026-12-26T04:05:00.000Z" },
        {
          launchDate: "2026-12-26",
          today: "2026-12-26",
          now: new Date("2026-12-26T04:10:00.000Z"),
          receiptIssuedAt,
        },
      )?.eligibility,
    ).toBe("receipt_window");
  });

  it("sem janela e sem frase explícita, dúvida é GPS nulo", () => {
    expect(
      cleanStationLocation(fresh, {
        launchDate: "2026-12-25",
        today: "2026-12-25",
        now,
      }),
    ).toBeNull();
  });

  it("captura fora da validade da proposta cai em silêncio", () => {
    expect(
      cleanStationLocation(
        { ...fresh, capturedAt: "2026-12-25T14:20:00.000Z" },
        explicit,
      ),
    ).toBeNull();
  });

  it("precisão pior que 50 m ou desconhecida descarta; faixas certas", () => {
    expect(stationAccuracyBucket(10)).toBe("le_10");
    expect(stationAccuracyBucket(11)).toBe("11_25");
    expect(stationAccuracyBucket(25)).toBe("11_25");
    expect(stationAccuracyBucket(26)).toBe("26_50");
    expect(stationAccuracyBucket(50)).toBe("26_50");
    expect(stationAccuracyBucket(51)).toBeNull();
    expect(stationAccuracyBucket(undefined)).toBeNull();
    expect(
      cleanStationLocation({ ...fresh, accuracyMeters: 80 }, explicit),
    ).toBeNull();
    expect(
      cleanStationLocation({ ...fresh, accuracyMeters: undefined }, explicit),
    ).toBeNull();
  });

  it("rumo parado ou sem velocidade é null; em movimento vira setor", () => {
    expect(stationHeadingSector(180, 0)).toBeNull();
    expect(stationHeadingSector(180, 1)).toBeNull();
    expect(stationHeadingSector(180, 1.99)).toBeNull();
    expect(stationHeadingSector(180, 2)).toBe(8);
    expect(stationHeadingSector(180, null)).toBeNull();
    expect(stationHeadingSector(0, 10)).toBe(0);
    expect(stationHeadingSector(90, 10)).toBe(4);
    expect(stationHeadingSector(359, 10)).toBe(0);
    expect(
      cleanStationLocation({ ...fresh, speedMps: 0 }, explicit)
        ?.headingSector,
    ).toBeNull();
  });

  it("coordenada fora de faixa ou zerada cai em silêncio", () => {
    expect(cleanStationLocation({ ...fresh, latitude: 91 }, explicit))
      .toBeNull();
    expect(
      cleanStationLocation(
        { ...fresh, latitude: 0, longitude: 0 },
        explicit,
      ),
    ).toBeNull();
    expect(cleanStationLocation(null, explicit)).toBeNull();
    expect(cleanStationLocation(undefined, explicit)).toBeNull();
  });
});

describe("frase explícita de abastecer agora", () => {
  it("reconhece o dito explícito e recusa o vago", () => {
    expect(hasExplicitFuelingNow("abasteci agora, 500 reais")).toBe(true);
    expect(hasExplicitFuelingNow("tô no posto, abasteci aqui")).toBe(true);
    expect(hasExplicitFuelingNow("abasteci hoje de manhã")).toBe(false);
    expect(hasExplicitFuelingNow("abasteci no posto ontem")).toBe(false);
    expect(hasExplicitFuelingNow("lança 500 de diesel")).toBe(false);
    expect(hasExplicitFuelingNow("não abasteci agora")).toBe(false);
    expect(hasExplicitFuelingNow("não estou no posto")).toBe(false);
  });

  it("reconhece abastecimento recém-concluído em linguagem natural", () => {
    expect(hasExplicitFuelingNow("acabei de abastecer agora aqui"))
      .toBe(true);
    expect(hasExplicitFuelingNow("acabei de abastecer")).toBe(true);
    expect(hasExplicitFuelingNow("enchi o tanque agora")).toBe(true);
    expect(hasExplicitFuelingNow("botei diesel agora")).toBe(true);
  });

  it("veto absoluto vence positivo no mesmo turno", () => {
    expect(
      hasExplicitFuelingNow("acabei de abastecer agora, mas foi ontem"),
    ).toBe(false);
    expect(
      hasExplicitFuelingNow("acabei de abastecer aqui semana passada"),
    ).toBe(false);
    expect(hasExplicitFuelingNow("não foi agora, acabei de abastecer"))
      .toBe(false);
    expect(hasExplicitFuelingNow("não tô mais no posto")).toBe(false);
    expect(hasExplicitFuelingNow("vou abastecer agora")).toBe(false);
    expect(hasExplicitFuelingNow("tô indo abastecer aqui na frente"))
      .toBe(false);
  });
});

describe("captura congelada na proposta", () => {
  const capture = {
    latitude: -29.9006,
    longitude: -50.2221,
    heading: null,
    speedMps: null,
    accuracyMeters: 12,
    capturedAt: new Date().toISOString(),
  };
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());

  it("um abastecimento elegível recebe a captura na montagem", () => {
    const [proposal] = attachStationIdentityToProposals(
      [fuelingProposal({ date: today })],
      capture,
      { explicitNow: true },
      today,
    );
    expect(proposal.stationLocation).toEqual(capture);
    expect(proposal.explicitNow).toBe(true);
  });

  it("lote com dois abastecimentos nunca divide a coordenada", () => {
    const items = attachStationIdentityToProposals(
      [
        fuelingProposal({ date: today }),
        fuelingProposal({
          date: today,
          idempotencyKey: "33333333-3333-4333-8333-333333333333",
        }),
      ],
      capture,
      { explicitNow: true },
      today,
    );
    expect(items.every((item) => item.stationLocation === undefined))
      .toBe(true);
  });

  it("lote com um abastecimento e uma despesa anexa só no abastecimento", () => {
    const items = attachStationIdentityToProposals(
      [
        fuelingProposal({ date: today }),
        {
          kind: "despesa",
          idempotencyKey: "44444444-4444-4444-8444-444444444444",
          tripId: TRIP_ID,
          tripLabel: "Viagem",
          value: 50,
          category: "pedagio",
          date: today,
        },
      ],
      capture,
      { explicitNow: true },
      today,
    );
    expect(items[0].stationLocation).toEqual(capture);
    expect(items[1].stationLocation).toBeUndefined();
  });

  it("sem elegibilidade a captura nem entra na proposta", () => {
    const [proposal] = attachStationIdentityToProposals(
      [fuelingProposal({ date: today })],
      capture,
      {},
      today,
    );
    expect(proposal.stationLocation).toBeUndefined();
  });

  it("cliente preserva o metadado congelado e descarta o torto", () => {
    const parsed = parseBinoProposal({
      ...fuelingProposal({ date: today }),
      stationCnpj: VALID_CNPJ,
      cnpjSource: "nfce_qr",
      stationLocation: capture,
    });
    expect(parsed?.stationCnpj).toBe(VALID_CNPJ);
    expect(parsed?.stationLocation).toEqual(capture);
    const torto = parseBinoProposal({
      ...fuelingProposal({ date: today }),
      stationLocation: { ...capture, accuracyMeters: 500 },
    });
    expect(torto?.stationLocation).toBeUndefined();
  });
});

describe("CNPJ e GPS fora de contexto, histórico e logs", () => {
  it("sanitização mascara CNPJ e chave antes do modelo", () => {
    const key = nfceKey();
    const clean = sanitizeText(
      `abasteci agora, cnpj 11.222.333/0001-81, chave ${key}`,
    );
    expect(clean.text).not.toContain(VALID_CNPJ);
    expect(clean.text).not.toContain("11.222.333/0001-81");
    expect(clean.text).not.toContain(key);
    expect(clean.removed).toContain("CNPJ");
    const bare = sanitizeText(`cnpj do posto ${VALID_CNPJ} obrigado`);
    expect(bare.text).not.toContain(VALID_CNPJ);
  });

  it("contexto vivo e intenção não carregam identidade do posto", () => {
    const contextSource = readFileSync(
      "supabase/functions/_shared/bino/context.ts",
      "utf8",
    );
    const orchestratorSource = readFileSync(
      "supabase/functions/_shared/bino/orchestrator.ts",
      "utf8",
    );
    for (const source of [contextSource, orchestratorSource]) {
      expect(source).not.toContain("stationCnpj");
      expect(source).not.toContain("stationLocation");
      expect(source).not.toContain("fueling_station_identity");
    }
  });
});

describe("contrato da migration", () => {
  const migration = readFileSync(
    "supabase/migrations/20261225160000_bino_cnpj_gps_abastecimento.sql",
    "utf8",
  );

  it("tabela auxiliar 1:1 com cascata, sem colunas em fuelings", () => {
    expect(migration).toContain(
      "CREATE TABLE IF NOT EXISTS public.fueling_station_identity",
    );
    expect(migration).toContain(
      "REFERENCES public.fuelings (id) ON DELETE CASCADE",
    );
    expect(migration).toContain("latitude numeric(8, 4)");
    expect(migration).toContain("longitude numeric(9, 4)");
    expect(migration).toContain("heading_sector smallint");
    expect(migration).toContain("accuracy_bucket");
    expect(migration).toContain("share_for_station_base");
    expect(migration).toContain("consent_version");
    expect(migration).not.toContain("ALTER TABLE public.fuelings");
  });

  it("RLS só leitura do dono, sem escrita direta do cliente", () => {
    expect(migration).toContain("ENABLE ROW LEVEL SECURITY");
    expect(migration).toContain(
      "GRANT SELECT ON TABLE public.fueling_station_identity TO authenticated",
    );
    expect(migration).not.toMatch(
      /GRANT (INSERT|UPDATE|DELETE)[^;]*TO authenticated/,
    );
    expect(migration).toContain("(select auth.uid()) = user_id");
  });

  it("RPCs SECURITY DEFINER com EXECUTE só para authenticated", () => {
    for (
      const fn of [
        "bino_record_station_identity(uuid, jsonb)",
        "bino_delete_station_locations()",
        "bino_revoke_station_sharing()",
      ]
    ) {
      expect(migration).toContain(
        `GRANT EXECUTE ON FUNCTION public.${fn}\n  TO authenticated;`,
      );
      expect(migration).toContain(
        `REVOKE ALL ON FUNCTION public.${fn}\n  FROM PUBLIC, anon, authenticated, service_role;`,
      );
    }
    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).toContain("SET search_path = pg_catalog");
    for (
      const fn of [
        "bino_record_station_identity",
        "bino_delete_station_locations",
        "bino_revoke_station_sharing",
      ]
    ) {
      const block = migration.slice(
        migration.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}`),
        migration.indexOf("$$;", migration.indexOf(fn)),
      );
      expect(block).toContain("SECURITY DEFINER");
      expect(block).toContain("SET search_path = pg_catalog");
    }
    expect(migration).toContain("FROM PUBLIC, anon, authenticated, service_role");
    expect(migration).toContain("station_mapping_enabled boolean");
    expect(migration).toContain("NOT NULL DEFAULT false");
  });

  it("apagar e revogar não tocam em fuelings", () => {
    const deleteFn = migration.slice(
      migration.indexOf("bino_delete_station_locations"),
      migration.indexOf("bino_revoke_station_sharing"),
    );
    expect(deleteFn).not.toContain("public.fuelings");
    expect(deleteFn).toContain("station_locations_deleted_at");
    expect(migration).toContain("v_locations_deleted_at IS NOT NULL");
    expect(migration).toContain("ON CONFLICT (fueling_id) DO NOTHING");
  });
});

describe("captura no aparelho sem atrito", () => {
  it("permissão negada devolve undefined e nunca lança", async () => {
    profileMock.enabled = true;
    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition: (
          _ok: unknown,
          fail: (error: unknown) => void,
        ) => fail(new Error("denied")),
      },
    });
    await expect(captureStationLocationAtFlowStart("eligible_candidate"))
      .resolves.toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("cancelar antes do perfil voltar não inicia o GPS depois", async () => {
    profileMock.enabled = true;
    profileMock.delayMs = 30;
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    const controller = new AbortController();
    const pending = captureStationLocationAtFlowStart(
      "eligible_candidate",
      controller.signal,
    );
    controller.abort();
    await expect(pending).resolves.toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(getCurrentPosition).not.toHaveBeenCalled();
    profileMock.delayMs = 0;
    vi.unstubAllGlobals();
  });

  it("opt-in desligado nem pede permissão", async () => {
    profileMock.enabled = false;
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    await expect(captureStationLocationAtFlowStart("eligible_candidate"))
      .resolves.toBeUndefined();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    profileMock.enabled = true;
  });

  it("mídia opaca sem permissão concedida não captura", async () => {
    profileMock.enabled = true;
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "prompt" }) },
    });
    await expect(captureStationLocationAtFlowStart("opaque_media"))
      .resolves.toBeUndefined();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("mídia opaca com permissão negada ou desconhecida não captura", async () => {
    profileMock.enabled = true;
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "denied" }) },
    });
    await expect(captureStationLocationAtFlowStart("opaque_media"))
      .resolves.toBeUndefined();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    await expect(captureStationLocationAtFlowStart("opaque_media"))
      .resolves.toBeUndefined();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("mídia opaca com permissão já concedida captura sem pedir nada", async () => {
    profileMock.enabled = true;
    const getCurrentPosition = vi.fn((ok: (position: unknown) => void) =>
      ok({
        coords: {
          latitude: -29.9006,
          longitude: -50.2221,
          heading: null,
          speed: null,
          accuracy: 12,
        },
        timestamp: Date.now(),
      })
    );
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "granted" }) },
    });
    const capture = await captureStationLocationAtFlowStart("opaque_media");
    expect(capture?.latitude).toBe(-29.9006);
    expect(capture?.longitude).toBe(-50.2221);
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("áudio leva a captura congelada só com permissão já concedida", async () => {
    profileMock.enabled = true;
    profileMock.lastInvoke = null;
    const getCurrentPosition = vi.fn((ok: (position: unknown) => void) =>
      ok({
        coords: {
          latitude: -29.9006,
          longitude: -50.2221,
          heading: null,
          speed: null,
          accuracy: 12,
        },
        timestamp: Date.now(),
      })
    );
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "granted" }) },
    });
    await callBinoAudio({ data: "AAAA", mimeType: "audio/webm" }, []);
    expect(profileMock.lastInvoke?.body.stationLocation).toMatchObject({
      latitude: -29.9006,
      longitude: -50.2221,
      accuracyMeters: 12,
    });

    profileMock.lastInvoke = null;
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "prompt" }) },
    });
    await callBinoAudio({ data: "AAAA", mimeType: "audio/webm" }, []);
    expect(profileMock.lastInvoke?.body).not.toHaveProperty("stationLocation");
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("mídia opaca com opt-in desligado não captura mesmo com permissão concedida", async () => {
    profileMock.enabled = false;
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "granted" }) },
    });
    await expect(captureStationLocationAtFlowStart("opaque_media"))
      .resolves.toBeUndefined();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    profileMock.enabled = true;
    vi.unstubAllGlobals();
  });
  it("texto comum nunca aciona GPS nem envia localização", async () => {
    profileMock.enabled = true;
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "granted" }) },
    });
    for (const text of ["oi Bino", "qual meu saldo?", "lança 40 de almoço"]) {
      profileMock.lastInvoke = null;
      await callBinoChatWithProposal(text, []);
      expect(profileMock.lastInvoke?.body).not.toHaveProperty(
        "stationLocation",
      );
    }
    expect(getCurrentPosition).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("foto com legenda comum usa o fallback de mídia opaca", async () => {
    profileMock.enabled = true;
    profileMock.lastInvoke = null;
    const getCurrentPosition = vi.fn((ok: (position: unknown) => void) =>
      ok({
        coords: {
          latitude: -29.9006,
          longitude: -50.2221,
          heading: null,
          speed: null,
          accuracy: 12,
        },
        timestamp: Date.now(),
      })
    );
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "granted" }) },
    });
    await callBinoImage(
      { data: "AAAA", mimeType: "image/jpeg" },
      "olha isso",
      [],
    );
    expect(profileMock.lastInvoke?.body.stationLocation).toMatchObject({
      latitude: -29.9006,
      longitude: -50.2221,
    });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("foto sem legenda com permissão pendente não pede GPS", async () => {
    profileMock.enabled = true;
    profileMock.lastInvoke = null;
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition },
      permissions: { query: async () => ({ state: "prompt" }) },
    });
    await callBinoImage({ data: "AAAA", mimeType: "image/jpeg" }, undefined, []);
    expect(profileMock.lastInvoke?.body).not.toHaveProperty("stationLocation");
    expect(getCurrentPosition).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("captura com sucesso no aparelho", () => {
  it("devolve a captura congelada com velocidade e precisão", async () => {
    profileMock.enabled = true;
    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition: (ok: (position: unknown) => void) =>
          ok({
            coords: {
              latitude: -29.9006,
              longitude: -50.2221,
              heading: 180,
              speed: 8,
              accuracy: 12,
            },
            timestamp: Date.now(),
          }),
      },
    });
    const capture = await captureStationLocationAtFlowStart("eligible_candidate");
    expect(capture?.latitude).toBe(-29.9006);
    expect(capture?.speedMps).toBe(8);
    expect(capture?.accuracyMeters).toBe(12);
    vi.unstubAllGlobals();
  });

  it("precisão pior que 50 m no aparelho devolve undefined", async () => {
    profileMock.enabled = true;
    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition: (ok: (position: unknown) => void) =>
          ok({
            coords: {
              latitude: -29.9006,
              longitude: -50.2221,
              heading: null,
              speed: null,
              accuracy: 90,
            },
            timestamp: Date.now(),
          }),
      },
    });
    await expect(captureStationLocationAtFlowStart("eligible_candidate"))
      .resolves.toBeUndefined();
    vi.unstubAllGlobals();
  });
});

describe("captura reduzida e congelada", () => {
  it("precisão, rumo e velocidade são reduzidos antes de guardar", () => {
    const reduced = cleanStationCapture({
      latitude: -29.90063812,
      longitude: -50.22208634,
      heading: 181.6,
      speedMps: 8.4,
      accuracyMeters: 12,
      capturedAt: "2026-12-25T14:58:00.000Z",
    });
    expect(reduced).toEqual({
      latitude: -29.9006,
      longitude: -50.2221,
      heading: 180,
      speedMps: 2,
      accuracyMeters: 25,
      capturedAt: "2026-12-25T14:58:00.000Z",
    });
  });

  it("correção não move o posto: a captura congelada manda", () => {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
    }).format(new Date());
    const frozen = {
      latitude: -29.9006,
      longitude: -50.2221,
      heading: null,
      speedMps: null,
      accuracyMeters: 25,
      capturedAt: new Date().toISOString(),
    };
    const freshElsewhere = {
      ...frozen,
      latitude: -30.1006,
      longitude: -51.2221,
    };
    const [proposal] = attachStationIdentityToProposals(
      [{
        kind: "abastecimento",
        date: today,
        explicitNow: true,
        stationLocation: frozen,
      }],
      freshElsewhere,
      {},
      today,
    );
    expect(proposal.stationLocation).toEqual(frozen);
  });
});
