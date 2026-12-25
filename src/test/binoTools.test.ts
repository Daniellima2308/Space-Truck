import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  editBatchItem,
  formatSimulationReply,
  parseBatchCorrection,
  resolveFreightSimulation,
  simulateFreight,
  type BatchProposal,
} from "../../supabase/functions/_shared/bino/tools";

describe("simulação de frete do Bino", () => {
  it("calcula diesel, pedágio, comissão, líquido, por km e margem", () => {
    const simulation = simulateFreight({
      freightValue: 10000,
      distanceKm: 1000,
      dieselPrice: 6,
      tollValue: 300,
      averageKmPerLiter: 2.5,
      averageSource: "real",
      commissionPercent: 17,
      commissionSource: "real",
    });
    expect(simulation).toMatchObject({
      dieselLiters: 400,
      dieselCost: 2400,
      tollValue: 300,
      commissionValue: 1700,
      totalCosts: 4400,
      netValue: 5600,
      grossPerKm: 10,
      costPerKm: 4.4,
      netPerKm: 5.6,
      marginPercent: 56,
    });
  });

  it("resposta nomeia cada premissa e diz que nada foi lançado", () => {
    const resolved = resolveFreightSimulation(
      {
        freightValue: 10000,
        distanceKm: 1000,
        tollValue: null,
        dieselPrice: 6,
        averageKmPerLiter: null,
        commissionPercent: null,
      },
      { averageKmPerLiter: 2.5, commissionPercent: 17 },
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.simulation.averageSource).toBe("real");
    expect(resolved.simulation.commissionSource).toBe("real");
    expect(resolved.simulation.tollSource).toBe("zero_assumido");
    expect(resolved.reply).toContain("sua média real calculada");
    expect(resolved.reply).toContain("sua comissão padrão cadastrada");
    expect(resolved.reply).toContain("pedágio assumido como zero");
    expect(resolved.reply).toContain("nada foi lançado");
  });

  it("premissa informada manda sobre a real e zero informado é informação", () => {
    const resolved = resolveFreightSimulation(
      {
        freightValue: 5000,
        distanceKm: 500,
        tollValue: 0,
        dieselPrice: 6,
        averageKmPerLiter: 2,
        commissionPercent: 0,
      },
      { averageKmPerLiter: 3.2, commissionPercent: 17 },
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.simulation).toMatchObject({
      averageKmPerLiter: 2,
      averageSource: "informada",
      commissionPercent: 0,
      commissionSource: "informada",
      tollValue: 0,
      tollSource: "informado",
    });
    expect(resolved.reply).toContain("média informada por você");
    expect(resolved.reply).toContain("comissão informada por você");
    expect(resolved.reply).toContain("pedágio informado por você");
  });

  it("sem comissão real nem informada, zero assumido fica declarado", () => {
    const simulation = simulateFreight({
      freightValue: 5000,
      distanceKm: 500,
      dieselPrice: 6,
      averageKmPerLiter: 2.5,
      averageSource: "assumida",
    });
    expect(simulation).not.toBeNull();
    const reply = formatSimulationReply(simulation!);
    expect(reply).toContain("média assumida nesta simulação");
    expect(reply).toContain("comissão assumida como zero");
    expect(reply).toContain("pedágio assumido como zero");
  });

  it("pergunta só o que falta, sem inventar média", () => {
    const resolved = resolveFreightSimulation(
      {
        freightValue: null,
        distanceKm: 1000,
        tollValue: null,
        dieselPrice: null,
        averageKmPerLiter: null,
        commissionPercent: null,
      },
      { averageKmPerLiter: null, commissionPercent: 17 },
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.missing).toEqual([
      "freightValue",
      "dieselPrice",
      "averageKmPerLiter",
    ]);
    expect(resolved.question).toContain("o valor do frete");
    expect(resolved.question).toContain("o preço do diesel por litro");
    expect(resolved.question).toContain("a média do caminhão em km/L");
    expect(resolved.question).not.toContain("pedágio");
    expect(resolved.question).not.toContain("comissão");
  });

  it("campo inválido não cai para média, comissão ou pedágio padrão", () => {
    const resolved = resolveFreightSimulation(
      {
        freightValue: 10000,
        distanceKm: 1000,
        tollValue: null,
        dieselPrice: 6,
        averageKmPerLiter: null,
        commissionPercent: null,
        invalidFields: ["tollValue", "commissionPercent"],
      },
      { averageKmPerLiter: 2.5, commissionPercent: 17 },
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.question).toContain("o valor do pedágio");
    expect(resolved.question).toContain("o percentual de comissão");
    expect(resolved.question).toContain("não vou trocar por outro valor");
  });

  it("comissão padrão impossível pergunta em vez de assumir zero", () => {
    const resolved = resolveFreightSimulation(
      {
        freightValue: 10000,
        distanceKm: 1000,
        tollValue: 0,
        dieselPrice: 6,
        averageKmPerLiter: 2.5,
        commissionPercent: null,
      },
      { averageKmPerLiter: null, commissionPercent: 120 },
    );
    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.question).toContain("comissão padrão cadastrada");
  });

  it("entrada impossível não vira conta chutada", () => {
    expect(simulateFreight({
      freightValue: 0,
      distanceKm: 1000,
      dieselPrice: 6,
      averageKmPerLiter: 2.5,
    })).toBeNull();
    expect(simulateFreight({
      freightValue: 10000,
      distanceKm: 1000,
      dieselPrice: 6,
      averageKmPerLiter: 0,
    })).toBeNull();
    expect(simulateFreight({
      freightValue: 10000,
      distanceKm: 1000,
      dieselPrice: 6,
      averageKmPerLiter: 2.5,
      commissionPercent: 120,
    })).toBeNull();
  });
});

const batch: BatchProposal<{
  idempotencyKey: string;
  tripId: string;
  tripLabel: string;
  value: number;
  kind: string;
}> = {
  idempotencyKey: "lote-1",
  tripId: "viagem-1",
  tripLabel: "Viagem aberta",
  version: 1,
  items: [
    {
      idempotencyKey: "item-1",
      tripId: "viagem-1",
      tripLabel: "Viagem aberta",
      value: 50,
      kind: "despesa",
    },
    {
      idempotencyKey: "item-2",
      tripId: "viagem-1",
      tripLabel: "Viagem aberta",
      value: 80,
      kind: "despesa",
    },
    {
      idempotencyKey: "item-3",
      tripId: "viagem-1",
      tripLabel: "Viagem aberta",
      value: 650,
      kind: "abastecimento",
    },
  ],
};

describe("lote de lançamentos do Bino", () => {
  it("editar um item preserva os demais e sobe a versão", () => {
    const edited = editBatchItem(batch, 1, 95.5);
    expect(edited).not.toBeNull();
    expect(edited!.version).toBe(2);
    expect(edited!.items[1].value).toBe(95.5);
    expect(edited!.items[1]).not.toBe(batch.items[1]);
    expect(edited!.items[0]).toBe(batch.items[0]);
    expect(edited!.items[2]).toBe(batch.items[2]);
    expect(batch.items[1].value).toBe(80);
    expect(editBatchItem(batch, 3, 10)).toBeNull();
    expect(editBatchItem(batch, 0, 0)).toBeNull();
    expect(editBatchItem(batch, 0, -5)).toBeNull();
  });

  it("correção conversacional simples devolve índice e valor", () => {
    expect(parseBatchCorrection("corrige o item 2 para 50")).toEqual({
      index: 1,
      itemNumber: 2,
      value: 50,
    });
    expect(parseBatchCorrection("item 2 é 50 reais")).toEqual({
      index: 1,
      itemNumber: 2,
      value: 50,
    });
    expect(parseBatchCorrection("o segundo item ficou 50,50")).toEqual({
      index: 1,
      itemNumber: 2,
      value: 50.5,
    });
    expect(parseBatchCorrection("ajusta o item 3 pra R$ 1.240,50")).toEqual({
      index: 2,
      itemNumber: 3,
      value: 1240.5,
    });
    expect(parseBatchCorrection("lança 50 de pedágio")).toBeNull();
    expect(parseBatchCorrection("item 2 é -50")).toBeNull();
    expect(parseBatchCorrection("corrige o item 0 para 50")).toBeNull();
    expect(parseBatchCorrection("corrige o item 2 para 50,555")).toBeNull();
    expect(parseBatchCorrection("item 2 é 1.2345")).toBeNull();
    expect(parseBatchCorrection("corrige o item 2 para 50.")).toEqual({
      index: 1,
      itemNumber: 2,
      value: 50,
    });
  });
});

describe("migration do lote atômico", () => {
  const sql = readFileSync(
    "supabase/migrations/20261224120000_bino_lote_atomico.sql",
    "utf8",
  );

  it("RPCs rodam como o usuário, sem search_path aberto", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.bino_confirm_batch");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.bino_undo_batch");
    expect(sql.match(/\nSECURITY INVOKER\n/g)).toHaveLength(2);
    expect(sql.match(/SET search_path = ''/g)).toHaveLength(2);
    expect(sql).not.toContain("SECURITY DEFINER");
    expect(sql).toContain("p_require_existing boolean DEFAULT false");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.bino_confirm_batch(uuid, uuid, jsonb, boolean)");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.bino_undo_batch(jsonb)");
    expect(sql).toContain("(item ->> 'table') IS NULL");
    expect(sql).toContain("(record ->> 'table') IS NULL");
    expect(sql).toContain("lower(item -> 'row' ->> 'id')");
    expect(sql).toContain("lower(record ->> 'id')");
    expect(sql).toContain("pg_catalog.make_date");
    expect(sql).toContain("Mesmo id com valor diferente");
    // CASE dentro de IF sem parênteses quebra o parser do plpgsql
    // na criação da função (provado em produção): sempre "OR (CASE".
    expect(sql.match(/OR \(CASE/g)).toHaveLength(3);
    expect(sql).not.toMatch(/OR CASE\n/);
  });

  it("confirmar trava a viagem, reconhece repetição e completa o que falta", () => {
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("'already_saved'");
    expect(sql).toContain("'inserted'");
    expect(sql).toContain("'conflict'");
    expect(sql).toContain("'trip_closed'");
    expect(sql).toContain("'trip_not_found'");
    // Conflito invisível derruba a transação: nenhum item entra.
    expect(sql).toContain("RAISE EXCEPTION 'conflito_lancamento'");
    // Status do frete decidido um a um, sob a trava da viagem.
    expect(sql).toContain("status IN ('in_progress', 'planned')");
    expect(sql).toContain("WITH ORDINALITY");
  });

  it("desfazer ignora ausente, limpa rateio e pede recálculo", () => {
    expect(sql).toContain("source_fueling_id IN");
    expect(sql).toContain("'already_undone'");
    expect(sql).toContain("'needs_reprocess'");
    expect(sql).toContain("'trip_id', v_trip_id");
    expect(sql).toContain("'vehicle_id', v_vehicle_id");
    expect(sql).toContain("'removed', v_removed");
  });
});
