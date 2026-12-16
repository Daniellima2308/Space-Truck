import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  estimateTankCapacity,
  litersAboveTankEstimate,
} from "@/lib/tankCapacity";
import { TankCapacityCard } from "@/components/trip/TankCapacityCard";
import { getEmptyKmStatus } from "@/domain/operation/tripSummaries";
import {
  getAverageSanityWarning,
  validateKmByContext,
} from "@/lib/fieldValidation";
import { fetchAllRows, PAGE_SIZE } from "@/lib/pagination";
import type { Trip } from "@/types";

const full = (liters: number) => ({ liters, fullTank: true });
const partial = (liters: number) => ({ liters, fullTank: false });

describe("estimativa de capacidade do tanque", () => {
  it("sem fechamento de tanque cheio, não estima nada", () => {
    expect(estimateTankCapacity([])).toBeNull();
    expect(estimateTankCapacity([partial(200)])).toBeNull();
  });

  it("um fechamento só: piso conhecido, confiança baixa, faixa aberta", () => {
    const estimate = estimateTankCapacity([full(268)])!;
    expect(estimate.floorLiters).toBe(268);
    expect(estimate.confidence).toBe("baixa");
    expect(estimate.rangeLiters[0]).toBe(268);
    expect(estimate.rangeLiters[1]).toBeGreaterThan(268);
    expect(estimate.closingsMissing).toBeGreaterThan(0);
  });

  it("vários fechamentos perto do piso cravam tamanho comum", () => {
    const estimate = estimateTankCapacity([
      full(255),
      full(262),
      full(268),
      full(260),
      full(266),
      full(258),
      partial(90),
    ])!;
    expect(estimate.estimatedLiters).toBe(275);
    expect(estimate.confidence).toBe("alta");
    expect(estimate.rangeLiters).toEqual([275, 275]);
    expect(estimate.closingsUsed).toBe(6);
    expect(estimate.closingsMissing).toBe(0);
  });

  it("litros acima do tanque pedem confirmação; dentro, não", () => {
    const estimate = estimateTankCapacity([
      full(255),
      full(262),
      full(268),
      full(260),
      full(266),
    ]);
    expect(litersAboveTankEstimate(270, estimate)).toBe(false);
    expect(litersAboveTankEstimate(400, estimate)).toBe(true);
    expect(litersAboveTankEstimate(400, null)).toBe(false);
  });

  it("card fechado lê em 3 segundos e expande com a explicação simples", () => {
    const estimate = estimateTankCapacity([
      full(255),
      full(262),
      full(268),
      full(260),
      full(266),
      full(258),
    ])!;
    render(<TankCapacityCard estimate={estimate} />);
    const button = screen.getByRole("button", { expanded: false });
    expect(button).toHaveTextContent("Diesel estimado agora");
    expect(
      screen.getByText("Tanque estimado em 275 litros (6 abastecimentos cheios)"),
    ).toBeTruthy();
    fireEvent.click(button);
    expect(screen.getByRole("button", { expanded: true })).toBeTruthy();
    expect(screen.getByText(/Maior enchimento que já vi/)).toBeTruthy();
    expect(screen.getByText("268 litros")).toBeTruthy();
    expect(
      screen.getByText("Tanque estimado em 275 litros (6 abastecimentos cheios)"),
    ).toBeTruthy();
    expect(screen.getByText("Toque pra fechar")).toBeTruthy();
  });
});

describe("km vazio", () => {
  const baseTrip = {
    id: "t1",
    status: "open",
    estimatedDistance: 0,
    fuelings: [
      { kmCurrent: 100_000 },
      { kmCurrent: 101_000 },
    ],
    freights: [],
  } as unknown as Trip;

  it("fecha quando todo frete tem km", () => {
    const trip = {
      ...baseTrip,
      freights: [
        {
          status: "completed",
          kmInitial: 100_100,
          estimatedDistance: 800,
        },
      ],
    } as unknown as Trip;
    const status = getEmptyKmStatus(trip);
    expect(status.freightsMissingKm).toBe(0);
    expect(status.emptyKm).toBe(200);
  });

  it("frete sem km trava a conta em vez de mostrar pela metade", () => {
    const trip = {
      ...baseTrip,
      freights: [
        { status: "completed", kmInitial: 0, estimatedDistance: 800 },
      ],
    } as unknown as Trip;
    const status = getEmptyKmStatus(trip);
    expect(status.freightsMissingKm).toBe(1);
    expect(status.emptyKm).toBeNull();
  });
});

describe("sanidade de km e média", () => {
  it("km zerado não passa", () => {
    expect(validateKmByContext(0, "Odômetro", []).isValid).toBe(false);
    expect(validateKmByContext(100_900, "Odômetro", []).isValid).toBe(true);
  });

  it("média absurda avisa; média de caminhão não", () => {
    expect(getAverageSanityWarning(900, 300)).toBeNull();
    expect(getAverageSanityWarning(9_000, 300)).toContain("dígito a mais");
  });
});

describe("paginação", () => {
  it("busca além das 1.000 linhas", async () => {
    const total = PAGE_SIZE + 250;
    const rows = await fetchAllRows<number>(async (from, to) => ({
      data: Array.from(
        { length: Math.max(0, Math.min(to + 1, total) - from) },
        (_, i) => from + i,
      ),
      error: null,
    }));
    expect(rows).toHaveLength(total);
    expect(rows[total - 1]).toBe(total - 1);
  });
});

import { estimateTankLevel, estimateTruckAverage } from "@/lib/tankLevel";

describe("nível estimado e litros pra encher", () => {
  const fuelings = [
    { liters: 260, kmCurrent: 97000, fullTank: true, date: "2026-11-20" },
    { liters: 262, kmCurrent: 97800, fullTank: true, date: "2026-11-27" },
    { liters: 268, kmCurrent: 98600, fullTank: true, date: "2026-12-04" },
    { liters: 260, kmCurrent: 99400, fullTank: true, date: "2026-12-08" },
    { liters: 266, kmCurrent: 100200, fullTank: true, date: "2026-12-12" },
    { liters: 258, kmCurrent: 101000, fullTank: true, date: "2026-12-15" },
  ];

  it("média tanque a tanque com faixa", () => {
    const average = estimateTruckAverage(fuelings)!;
    expect(average.kmPerLiter).toBeCloseTo(4000 / 1314, 3);
    expect(average.rangeKmPerLiter[0]).toBeLessThan(average.kmPerLiter);
    expect(average.rangeKmPerLiter[1]).toBeGreaterThan(average.kmPerLiter);
  });

  it("sem km novo, ancora no último lançado com data", () => {
    const level = estimateTankLevel(fuelings)!;
    expect(level.referenceKm).toBe(101000);
    expect(level.referenceIsInformed).toBe(false);
    expect(level.lastFuelingDate).toBe("2026-12-15");
    expect(level.remainingLiters).toBe(275);
    expect(level.litersToFillNow).toBe(0);
  });

  it("com km atual, nível, autonomia e litros pra encher agora", () => {
    const level = estimateTankLevel(fuelings, { currentKm: 101450 })!;
    // 450 km ÷ ~3,04 km/l ≈ 148 L gastos de 275.
    expect(level.remainingLiters).toBeGreaterThan(120);
    expect(level.remainingLiters).toBeLessThan(135);
    expect(level.litersToFillNow).toBe(275 - level.remainingLiters);
    expect(level.autonomyKm).toBeGreaterThan(350);
    expect(level.litersToFillRange[0]).toBeLessThanOrEqual(level.litersToFillNow);
    expect(level.litersToFillRange[1]).toBeGreaterThanOrEqual(level.litersToFillNow);
  });

  it("daqui a 150 km, litros pra encher lá; longe demais, não chega", () => {
    const level = estimateTankLevel(fuelings, {
      currentKm: 101450,
      extraKm: 150,
    })!;
    expect(level.future!.litersToFill).toBeGreaterThan(level.litersToFillNow);
    expect(level.future!.runsDry).toBe(false);
    const far = estimateTankLevel(fuelings, { extraKm: 5000 })!;
    expect(far.future!.runsDry).toBe(true);
  });

  it("piso de serra reduz a média em 18%, sem repetir a faixa", () => {
    const level = estimateTankLevel(fuelings, { currentKm: 101450 })!;
    // Redutor real de serra/carga sobre a média, não a pior média
    // do histórico: fica bem abaixo do limite baixo da faixa.
    expect(level.heavyAutonomyKm / level.autonomyKm).toBeCloseTo(0.82, 2);
    expect(level.heavyAutonomyKm).toBeLessThan(level.autonomyRangeKm[0]);
    expect(level.heavyAutonomyKm).toBeLessThan(level.autonomyKm);
  });

  it("parcial depois do cheio entra no nível", () => {
    const withPartial = [
      ...fuelings,
      { liters: 100, kmCurrent: 101300, fullTank: false, date: "2026-12-16" },
    ];
    const level = estimateTankLevel(withPartial, { currentKm: 101450 })!;
    const without = estimateTankLevel(fuelings, { currentKm: 101450 })!;
    expect(level.remainingLiters).toBe(without.remainingLiters + 100);
  });
});

describe("card v2 — autonomia herói, capacidade discreta", () => {
  const fuelings = [
    { liters: 260, kmCurrent: 97000, fullTank: true, date: "2026-11-20" },
    { liters: 262, kmCurrent: 97800, fullTank: true, date: "2026-11-27" },
    { liters: 268, kmCurrent: 98600, fullTank: true, date: "2026-12-04" },
    { liters: 260, kmCurrent: 99400, fullTank: true, date: "2026-12-08" },
    { liters: 266, kmCurrent: 100200, fullTank: true, date: "2026-12-12" },
    { liters: 258, kmCurrent: 101000, fullTank: true, date: "2026-12-15" },
    { liters: 10, kmCurrent: 101450, fullTank: false, date: "2026-12-16" },
  ];

  it("fechado: autonomia e nível primeiro, base da conta visível", () => {
    const estimate = estimateTankCapacity(fuelings)!;
    const { container } = render(
      <TankCapacityCard estimate={estimate} fuelings={fuelings} />,
    );
    const button = screen.getByRole("button", { expanded: false });
    expect(button).toHaveTextContent("Diesel estimado agora");
    expect(button).toHaveTextContent("Dá pra rodar");
    expect(button).toHaveTextContent(/Estimado no tanque/);
    expect(button).not.toHaveTextContent(/Tem no tanque/);
    // Piso de serra com redutor real, em texto neutro: âmbar fica
    // só pro alerta de conta velha. No exemplo, ~340 km, sem
    // repetir os 401 km do limite baixo da faixa.
    const heavyLine = screen.getByText(
      /Na serra ou com carga pesada, conta com [\d.]+ km\./,
    );
    expect(heavyLine).toHaveTextContent("conta com 342 km");
    expect(heavyLine.className).not.toContain("amber");
    expect(button).toHaveTextContent("entre 401 e 434 km");
    expect(button).toHaveTextContent("Pra encher");
    // Base visível já fechado: km lançado, data e média usada.
    expect(button).toHaveTextContent(
      "Conta pelo último km lançado: 101.450, em 16/12/2026",
    );
    expect(button).toHaveTextContent(/tua média de 3,0 km por litro/);
    // Capacidade depois da autonomia na ordem de leitura, discreta,
    // como rodapé do card inteiro.
    const text = container.textContent ?? "";
    expect(text.indexOf("Dá pra rodar")).toBeLessThan(
      text.indexOf("Tanque estimado em 275 litros (6 abastecimentos cheios)"),
    );
    // Tanque desenhado com líquido na altura real, % centralizado e
    // sem vazio/cheio nas pontas (eixo horizontal confundia a leitura).
    expect(
      screen.getByRole("img", { name: /Nível estimado: \d+% do tanque/ }),
    ).toBeTruthy();
    expect(screen.queryByText("vazio")).toBeNull();
    expect(screen.queryByText("cheio")).toBeNull();
    // Gatilho de expansão é a última linha do card fechado.
    expect(text.indexOf("Tanque estimado em 275 litros")).toBeLessThan(
      text.indexOf("Toque pra simular o próximo abastecimento"),
    );
    expect(
      (button.textContent ?? "")
        .trimEnd()
        .endsWith("Toque pra simular o próximo abastecimento"),
    ).toBe(true);
  });

  it("confiança média mantém a ressalva no rodapé", () => {
    const estimate = estimateTankCapacity([
      { liters: 260, fullTank: true },
      { liters: 262, fullTank: true },
      { liters: 268, fullTank: true },
    ])!;
    render(<TankCapacityCard estimate={estimate} />);
    expect(
      screen.getByText(
        "Tanque estimado em uns 275 litros (3 abastecimentos cheios)",
      ),
    ).toBeTruthy();
  });

  it("confiança baixa diz pelo menos no rodapé, sem cravar tamanho", () => {
    const estimate = estimateTankCapacity([
      { liters: 268, fullTank: true },
      { liters: 240, fullTank: true },
    ])!;
    render(<TankCapacityCard estimate={estimate} />);
    expect(
      screen.getByText(
        "Tanque estimado em pelo menos 268 litros (2 abastecimentos cheios)",
      ),
    ).toBeTruthy();
  });

  it("sem nível ainda: diz o que falta, sem inventar autonomia", () => {
    const estimate = estimateTankCapacity([
      { liters: 268, fullTank: true },
      { liters: 240, fullTank: true },
    ])!;
    render(<TankCapacityCard estimate={estimate} />);
    const button = screen.getByRole("button", { expanded: false });
    expect(button).toHaveTextContent("Ainda não sei quanto tem no tanque");
    expect(button).not.toHaveTextContent("Dá pra rodar");
    // Nível desconhecido nunca vira leitura de tanque vazio.
    expect(button).toHaveTextContent("Nível desconhecido");
    expect(button).not.toHaveTextContent("0% do tanque");
    expect(
      screen.getByLabelText("Nível do tanque desconhecido"),
    ).toBeTruthy();
  });

  it("expandido: simulador primeiro, explicação curta depois", () => {
    const estimate = estimateTankCapacity(fuelings)!;
    const { container } = render(
      <TankCapacityCard estimate={estimate} fuelings={fuelings} />,
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const text = container.textContent ?? "";
    expect(text.indexOf("Simula o próximo abastecimento")).toBeLessThan(
      text.indexOf("Como eu fiz a conta"),
    );
    // Rodapé de capacidade continua visível expandido, por último,
    // e o fechamento é explícito no fim do expandido.
    expect(
      screen.getByText("Tanque estimado em 275 litros (6 abastecimentos cheios)"),
    ).toBeTruthy();
    expect(screen.getByText("Toque pra fechar")).toBeTruthy();
    expect(screen.queryByText("Pra encher agora")).toBeNull();
    // Sem til nos números grandes e margem da autonomia em km.
    expect(container.textContent).not.toContain("~");
    expect(screen.getByText(/entre .* km, pela tua média/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Km atual/), {
      target: { value: "101450" },
    });
    fireEvent.change(screen.getByLabelText(/Vou abastecer daqui a/), {
      target: { value: "150" },
    });
    expect(screen.getByText(/Daqui a 150 km, pra encher/)).toBeTruthy();
    // Base muda pra km informado, sem esconder a troca.
    expect(
      screen.getByRole("button", { expanded: true }),
    ).toHaveTextContent("Conta pelo km 101.450 que tu informou");
    fireEvent.change(screen.getByLabelText(/Vou abastecer daqui a/), {
      target: { value: "900" },
    });
    expect(screen.getByText(/o tanque não chega/)).toBeTruthy();
    expect(screen.getByText(/Abastece antes/)).toBeTruthy();
  });

  it("abastecimento novo limpa a simulação antiga", () => {
    const estimate = estimateTankCapacity(fuelings)!;
    const { rerender } = render(
      <TankCapacityCard estimate={estimate} fuelings={fuelings} />,
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    fireEvent.change(screen.getByLabelText(/Km atual/), {
      target: { value: "101450" },
    });
    fireEvent.change(screen.getByLabelText(/Vou abastecer daqui a/), {
      target: { value: "150" },
    });
    const novos = [
      ...fuelings,
      { liters: 100, kmCurrent: 101600, fullTank: false, date: "2026-12-16" },
    ];
    rerender(
      <TankCapacityCard
        estimate={estimateTankCapacity(novos)!}
        fuelings={novos}
      />,
    );
    expect(screen.getByLabelText(/Km atual/)).toHaveValue("");
    expect(screen.getByLabelText(/Vou abastecer daqui a/)).toHaveValue("");
  });

  it("atalhos de distância simulam sem digitar e desligam no segundo toque", () => {
    const estimate = estimateTankCapacity(fuelings)!;
    render(<TankCapacityCard estimate={estimate} fuelings={fuelings} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const chip = screen.getByRole("button", { name: "300 km" });
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Daqui a 300 km, pra encher/)).toBeTruthy();
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/Daqui a 300 km/)).toBeNull();
  });

  it("fechar o card limpa os dois campos do simulador", () => {
    const estimate = estimateTankCapacity(fuelings)!;
    render(<TankCapacityCard estimate={estimate} fuelings={fuelings} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    fireEvent.change(screen.getByLabelText(/Km atual/), {
      target: { value: "101450" },
    });
    fireEvent.change(screen.getByLabelText(/Vou abastecer daqui a/), {
      target: { value: "150" },
    });
    fireEvent.click(screen.getByText("Toque pra fechar"));
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByLabelText(/Km atual/)).toHaveValue("");
    expect(screen.getByLabelText(/Vou abastecer daqui a/)).toHaveValue("");
  });

  it("nível baixo avisa pouco diesel já no fechado", () => {
    const low = [
      ...fuelings.slice(0, 6),
      { liters: 5, kmCurrent: 101700, fullTank: false, date: "2026-12-16" },
    ];
    const estimate = estimateTankCapacity(low)!;
    render(<TankCapacityCard estimate={estimate} fuelings={low} />);
    expect(screen.getByRole("button", { expanded: false })).toHaveTextContent(
      "Pouco diesel. Abastece logo que der.",
    );
  });

  it("lançamento com mais de 3 dias deixa a linha da conta âmbar", () => {
    const estimate = estimateTankCapacity(fuelings)!;
    const { rerender } = render(
      <TankCapacityCard
        estimate={estimate}
        fuelings={fuelings}
        now={new Date(2026, 11, 19)}
      />,
    );
    // Último lançamento em 16/12: 3 dias depois ainda não avisa.
    expect(screen.queryByText(/a conta pode estar velha/)).toBeNull();
    rerender(
      <TankCapacityCard
        estimate={estimate}
        fuelings={fuelings}
        now={new Date(2026, 11, 20)}
      />,
    );
    const line = screen.getByText(/a conta pode estar velha/);
    expect(line).toHaveTextContent("Faz 4 dias");
    expect(line.className).toContain("text-amber-700");
    expect(line.className).toContain("dark:text-amber-300");
  });

  it("tanque recém-cheio: pra encher zero, dito em palavra simples", () => {
    const estimate = estimateTankCapacity(fuelings.slice(0, 6))!;
    render(
      <TankCapacityCard estimate={estimate} fuelings={fuelings.slice(0, 6)} />,
    );
    const button = screen.getByRole("button", { expanded: false });
    expect(button).toHaveTextContent("Tá cheio");
    expect(button).toHaveTextContent(
      "Conta pelo último km lançado: 101.000, em 15/12/2026",
    );
  });
});
