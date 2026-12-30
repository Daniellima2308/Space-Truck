import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FuelTab } from "@/components/trip/FuelTab";
import { Trip } from "@/types";
import { pendingFuelingCreations } from "@/lib/pendingExpenseChanges";

vi.mock("@/components/ReceiptUpload", () => ({
  ReceiptUpload: ({ onChange }: { onChange: (value?: string) => void }) => (
    <button type="button" onClick={() => onChange("https://recibo")}>mock-receipt</button>
  ),
}));

vi.mock("@/components/ui/switch", () => ({
  Switch: ({ checked, onCheckedChange, id }: { checked?: boolean; onCheckedChange?: (next: boolean) => void; id?: string }) => (
    <input
      id={id}
      type="checkbox"
      checked={!!checked}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
    />
  ),
}));

const tripBase: Trip = {
  id: "trip-1",
  vehicleId: "vehicle-1",
  status: "open",
  freights: [],
  fuelings: [],
  expenses: [],
  personalExpenses: [],
  createdAt: new Date().toISOString(),
  estimatedDistance: 0,
};

describe("FuelTab", () => {
  it.each([
    [new Date(2026, 11, 31, 22, 30), "2026-12-31"],
    [new Date(2027, 0, 1, 0, 5), "2027-01-01"],
    [new Date(2028, 1, 29, 23, 45), "2028-02-29"],
  ] as const)("sugere a data local em %s", (now, expected) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(now);
      render(
        <FuelTab
          trip={tripBase}
          isOpen
          addFueling={vi.fn()}
          updateFueling={vi.fn().mockResolvedValue(undefined)}
          deleteFueling={vi.fn().mockResolvedValue(undefined)}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: /Adicionar abastecimento/i }));
      expect(screen.getByLabelText("Data do abastecimento")).toHaveValue(expected);
    } finally {
      vi.useRealTimers();
    }
  });

  it("salva abastecimento novo com parsing correto dos campos", async () => {
    const addFueling = vi.fn().mockResolvedValue(undefined);
    render(
      <FuelTab
        trip={tripBase}
        isOpen
        addFueling={addFueling}
        updateFueling={vi.fn().mockResolvedValue(undefined)}
        deleteFueling={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Adicionar abastecimento/i }));
    fireEvent.change(screen.getByPlaceholderText("Nome do Posto"), { target: { value: "Posto BR" } });
    fireEvent.change(screen.getByPlaceholderText("Valor Total (R$)"), { target: { value: "123456" } });
    fireEvent.change(screen.getByPlaceholderText("Litros"), { target: { value: "505" } });
    fireEvent.change(screen.getByPlaceholderText("Odômetro Atual (KM)"), { target: { value: "12345" } });
    fireEvent.change(screen.getByLabelText("Data do abastecimento"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByText("mock-receipt"));
    // Pergunta sempre: sem escolher tanque, salvar fica travado.
    expect(screen.getByRole("button", { name: "Salvar abastecimento" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Enchi o tanque" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar abastecimento" }));

    await waitFor(() => {
      expect(addFueling).toHaveBeenCalledWith(
        "trip-1",
        expect.objectContaining({
          stationName: "Posto BR",
          totalValue: 1234.56,
          date: "2026-11-30",
          liters: 505,
          kmCurrent: 12345,
          fullTank: true,
          receiptUrl: "https://recibo",
        }),
      );
    });
  });

  it("limpa valor zerado no blur e bloqueia submit inválido", async () => {
    const addFueling = vi.fn().mockResolvedValue(undefined);
    render(
      <FuelTab
        trip={tripBase}
        isOpen
        addFueling={addFueling}
        updateFueling={vi.fn().mockResolvedValue(undefined)}
        deleteFueling={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Adicionar abastecimento/i }));
    const valueInput = screen.getByPlaceholderText("Valor Total (R$)") as HTMLInputElement;
    fireEvent.focus(valueInput);
    fireEvent.blur(valueInput);
    expect(valueInput.value).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Salvar abastecimento" }));
    await waitFor(() => {
      expect(addFueling).not.toHaveBeenCalled();
    });
  });
});

describe("FuelTab - inclusão offline", () => {
  it("mostra item pendente, não inventa média e não duplica quando chega o registro confirmado", () => {
    const pending = pendingFuelingCreations([{id:"q-fuel",type:"addFueling",createdAt:"2026-12-09",payload:{id:"f-new",trip_id:"trip-1",station:"Posto local",total_value:300,liters:50,price_per_liter:6,km_current:1234,full_tank:true,date:"2026-12-09",receipt_url:"data:image/png;base64,AAAA"}}]);
    const props = {trip:tripBase,isOpen:true,addFueling:vi.fn(),updateFueling:vi.fn(),deleteFueling:vi.fn()};
    const view = render(<FuelTab {...props} pendingCreations={pending}/>);
    expect(screen.getByText("Posto local")).toBeInTheDocument();
    expect(screen.getByText("Inclusão pendente de sincronização")).toBeInTheDocument();
    expect(screen.queryByText("Marco Zero")).not.toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Editar abastecimento"})).toBeDisabled();
    expect(screen.getByRole("button",{name:"Excluir abastecimento"})).toBeDisabled();
    expect(JSON.stringify(pending)).not.toContain("base64");
    const trip = {...tripBase,fuelings:[{...pending[0].fueling,average:5}]};
    view.rerender(<FuelTab {...props} trip={trip} pendingCreations={pending}/>);
    expect(screen.getAllByText("Posto local")).toHaveLength(1);
    view.rerender(<FuelTab {...props} trip={trip} pendingCreations={[]}/>);
    expect(screen.getAllByText("Posto local")).toHaveLength(1);
    expect(screen.queryByText("Inclusão pendente de sincronização")).not.toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Editar abastecimento"})).toBeEnabled();
    expect(screen.getByText(/Média do trecho: 5/)).toBeInTheDocument();
  });

  it("não envia duas inclusões durante a mesma gravação", async () => {
    let finish!: () => void;
    const addFueling = vi.fn(() => new Promise<void>(resolve => {finish=resolve;}));
    render(<FuelTab trip={tripBase} isOpen addFueling={addFueling} updateFueling={vi.fn()} deleteFueling={vi.fn()}/>);
    fireEvent.click(screen.getByRole("button",{name:"Adicionar abastecimento"}));
    fireEvent.change(screen.getByPlaceholderText("Nome do Posto"),{target:{value:"Posto local"}});
    fireEvent.change(screen.getByPlaceholderText("Valor Total (R$)"),{target:{value:"30000"}});
    fireEvent.change(screen.getByPlaceholderText("Litros"),{target:{value:"50"}});
    fireEvent.change(screen.getByPlaceholderText("Odômetro Atual (KM)"),{target:{value:"1234"}});
    fireEvent.click(screen.getByRole("button",{name:"Foi parcial"}));
    const form = screen.getByRole("button",{name:"Salvar abastecimento"}).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(addFueling).toHaveBeenCalledTimes(1);
    await act(async()=>{finish();});
  });
});

describe("FuelTab - tanque cheio ou parcial", () => {
  it("novo sem escolha não salva; parcial grava fullTank false", async () => {
    const addFueling = vi.fn().mockResolvedValue(undefined);
    render(
      <FuelTab
        trip={tripBase}
        isOpen
        addFueling={addFueling}
        updateFueling={vi.fn().mockResolvedValue(undefined)}
        deleteFueling={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Adicionar abastecimento/i }));
    fireEvent.change(screen.getByPlaceholderText("Nome do Posto"), { target: { value: "Posto BR" } });
    fireEvent.change(screen.getByPlaceholderText("Valor Total (R$)"), { target: { value: "70000" } });
    fireEvent.change(screen.getByPlaceholderText("Litros"), { target: { value: "150" } });
    fireEvent.change(screen.getByPlaceholderText("Odômetro Atual (KM)"), { target: { value: "12345" } });
    const form = screen.getByRole("button", { name: "Salvar abastecimento" }).closest("form")!;
    fireEvent.submit(form);
    expect(addFueling).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Enchi o tanque" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Foi parcial" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Foi parcial" }));
    fireEvent.submit(form);
    await waitFor(() => {
      expect(addFueling).toHaveBeenCalledWith(
        "trip-1",
        expect.objectContaining({ fullTank: false }),
      );
    });
  });

  it("edição mostra o valor gravado marcado e permite trocar", async () => {
    const updateFueling = vi.fn().mockResolvedValue(undefined);
    const trip: Trip = {
      ...tripBase,
      fuelings: [{
        id: "fuel-1",
        tripId: "trip-1",
        stationName: "Posto BR",
        totalValue: 700,
        liters: 150,
        pricePerLiter: 4.67,
        kmCurrent: 12345,
        average: 0,
        fullTank: false,
        date: "2026-12-14",
      }],
    };
    render(
      <FuelTab
        trip={trip}
        isOpen
        addFueling={vi.fn().mockResolvedValue(undefined)}
        updateFueling={updateFueling}
        deleteFueling={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Editar abastecimento" }));
    expect(screen.getByRole("button", { name: "Foi parcial" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Enchi o tanque" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Enchi o tanque" }));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar abastecimento" }));
    await waitFor(() => {
      expect(updateFueling).toHaveBeenCalledWith(
        "trip-1",
        "fuel-1",
        expect.objectContaining({ fullTank: true, date: "2026-12-14" }),
      );
    });
  });

  it("parcial fechado por tanque cheio da viagem seguinte sai do aviso", () => {
    const partial = {
      id: "fuel-partial",
      tripId: "trip-1",
      stationName: "Posto da Serra",
      totalValue: 600,
      liters: 100,
      kmCurrent: 201350,
      pricePerLiter: 6,
      average: 0,
      fullTank: false,
      date: "2026-12-16",
    };
    const closingNextTrip = {
      ...partial,
      id: "fuel-closing",
      tripId: "trip-2",
      stationName: "Posto Graal",
      totalValue: 1500,
      liters: 250,
      kmCurrent: 201800,
      fullTank: true,
      average: 3,
    };
    render(
      <FuelTab
        trip={{ ...tripBase, fuelings: [partial] }}
        vehicleFuelings={[
          { ...partial, id: "fuel-base", kmCurrent: 200750, fullTank: true },
          partial,
          closingNextTrip,
        ]}
        isOpen
        addFueling={vi.fn().mockResolvedValue(undefined)}
        updateFueling={vi.fn().mockResolvedValue(undefined)}
        deleteFueling={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(
      screen.getByText("Parcial já contado na média do trecho que fechou depois."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/média só fecha depois/)).not.toBeInTheDocument();
  });
});
