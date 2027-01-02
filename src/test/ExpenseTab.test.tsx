import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ExpenseTab } from "@/components/trip/ExpenseTab";
import { Trip } from "@/types";
import { pendingExpenseChanges } from "@/lib/pendingExpenseChanges";
import type { OfflineAction } from "@/lib/offlineQueue";

vi.mock("@/components/ReceiptUpload", () => ({
  ReceiptUpload: ({ onChange }: { onChange: (value?: string) => void }) => (
    <button type="button" onClick={() => onChange("https://recibo-despesa")}>mock-receipt-expense</button>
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

describe("ExpenseTab", () => {
  it.each([
    [new Date(2026, 11, 31, 22, 30), "2026-12-31"],
    [new Date(2027, 0, 1, 0, 5), "2027-01-01"],
    [new Date(2028, 1, 29, 23, 45), "2028-02-29"],
  ] as const)("sugere a data local em %s", (now, expected) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(now);
      render(
        <ExpenseTab
          trip={tripBase}
          isOpen
          showForm
          setShowForm={vi.fn()}
          addExpense={vi.fn()}
          updateExpense={vi.fn().mockResolvedValue(undefined)}
          deleteExpense={vi.fn().mockResolvedValue(undefined)}
        />,
      );
      expect(screen.getByLabelText("Data da despesa")).toHaveValue(expected);
    } finally {
      vi.useRealTimers();
    }
  });

  it("salva despesa nova com fallback de descrição da categoria", async () => {
    const addExpense = vi.fn().mockResolvedValue(undefined);
    render(
      <ExpenseTab
        trip={tripBase}
        isOpen
        showForm
        setShowForm={vi.fn()}
        addExpense={addExpense}
        updateExpense={vi.fn().mockResolvedValue(undefined)}
        deleteExpense={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.change(screen.getByLabelText("Categoria da despesa"), { target: { value: "pedagio" } });
    fireEvent.change(screen.getByPlaceholderText("Valor (R$)"), { target: { value: "12345" } });
    fireEvent.change(screen.getByLabelText("Data da despesa"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByText("mock-receipt-expense"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar despesa" }));

    await waitFor(() => {
      expect(addExpense).toHaveBeenCalledWith(
        "trip-1",
        expect.objectContaining({
          category: "pedagio",
          description: "Pedágio",
          value: 123.45,
          date: "2026-11-30",
          receiptUrl: "https://recibo-despesa",
        }),
      );
    });
  });

  it("limpa valor zerado no blur e não envia despesa inválida", async () => {
    const addExpense = vi.fn().mockResolvedValue(undefined);
    render(
      <ExpenseTab
        trip={tripBase}
        isOpen
        showForm
        setShowForm={vi.fn()}
        addExpense={addExpense}
        updateExpense={vi.fn().mockResolvedValue(undefined)}
        deleteExpense={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const valueInput = screen.getByPlaceholderText("Valor (R$)") as HTMLInputElement;
    fireEvent.focus(valueInput);
    fireEvent.blur(valueInput);
    expect(valueInput.value).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Salvar despesa" }));

    await waitFor(() => {
      expect(addExpense).not.toHaveBeenCalled();
    });
  });
});

describe("ExpenseTab - ações offline pendentes", () => {
  const expense = { id:"e1", tripId:"trip-1", category:"pedagio" as const, description:"Original", value:100, date:"2026-12-09" };
  const trip = {...tripBase, expenses:[expense]};
  function action(type: string, payload: Record<string, unknown>): OfflineAction {
    return {type,payload,id:"q1",createdAt:"2026-12-09"};
  }

  it("mostra os novos dados e desabilita edição/exclusão enquanto pendentes", () => {
    const update = vi.fn();
    const remove = vi.fn();
    const pending = pendingExpenseChanges([action("updateExpense",{id:"e1",category:"alimentacao",description:"Editada",value:70,date:"2026-12-09",receipt_url:"data:image/png;base64,AAAA"})]);
    const props = {trip,isOpen:true,showForm:false,setShowForm:vi.fn(),addExpense:vi.fn(),updateExpense:update,deleteExpense:remove};
    const view = render(<ExpenseTab {...props} pendingChanges={pending}/>);
    expect(screen.queryByText("Original")).not.toBeInTheDocument();
    expect(screen.getByText("Editada")).toBeInTheDocument();
    expect(screen.getByText("Edição pendente de sincronização")).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Editar despesa"})).toBeDisabled();
    expect(screen.getByRole("button",{name:"Excluir despesa"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Editar despesa"}));
    fireEvent.click(screen.getByRole("button",{name:"Excluir despesa"}));
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(JSON.stringify(pending)).not.toContain("base64");
    view.rerender(<ExpenseTab {...props} trip={{...trip,expenses:[{...expense,description:"Editada",value:70}]}} pendingChanges={[]}/>);
    expect(screen.queryByText("Edição pendente de sincronização")).not.toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Editar despesa"})).toBeEnabled();
  });

  it("retira a linha excluída e mantém indicação separada sem ações", () => {
    render(<ExpenseTab trip={trip} isOpen showForm={false} setShowForm={vi.fn()} addExpense={vi.fn()} updateExpense={vi.fn()} deleteExpense={vi.fn()} pendingChanges={pendingExpenseChanges([action("deleteExpense",{id:"e1"})])}/>);
    expect(screen.queryByText("Original",{exact:true})).not.toBeInTheDocument();
    expect(screen.getByText("Exclusão pendente: Original")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Editar despesa"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Excluir despesa"})).not.toBeInTheDocument();
  });

  it("não envia duas edições enquanto a primeira ainda está sendo gravada", async () => {
    let finish!: () => void;
    const update = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    render(<ExpenseTab trip={trip} isOpen showForm={false} setShowForm={vi.fn()} addExpense={vi.fn()} updateExpense={update} deleteExpense={vi.fn()}/>);
    fireEvent.click(screen.getByRole("button",{name:"Editar despesa"}));
    expect(screen.getByLabelText("Data da despesa")).toHaveValue(expense.date);
    const form = screen.getByRole("button",{name:"Atualizar despesa"}).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(update).toHaveBeenCalledTimes(1);
    await act(async () => {finish();});
  });

  it("mantém a linha e a confirmação se enfileirar a exclusão falhar", async () => {
    const remove = vi.fn().mockRejectedValue(new Error("Fila indisponível"));
    render(<ExpenseTab trip={trip} isOpen showForm={false} setShowForm={vi.fn()} addExpense={vi.fn()} updateExpense={vi.fn()} deleteExpense={remove}/>);
    fireEvent.click(screen.getByRole("button",{name:"Excluir despesa"}));
    fireEvent.click(screen.getByRole("button",{name:"Excluir agora"}));
    await waitFor(() => expect(screen.getByRole("button",{name:"Excluir agora"})).toBeEnabled());
    expect(screen.getByText("Original",{exact:true})).toBeInTheDocument();
    expect(screen.queryByText("Exclusão pendente: Original")).not.toBeInTheDocument();
  });
});

describe("ExpenseTab - categoria sem pré-marcação", () => {
  it("não pré-seleciona Pedágio e sugere pela descrição", async () => {
    const addExpense = vi.fn().mockResolvedValue(undefined);
    render(<ExpenseTab trip={tripBase} isOpen showForm setShowForm={vi.fn()} addExpense={addExpense} updateExpense={vi.fn()} deleteExpense={vi.fn()} />);
    const select = screen.getByLabelText("Categoria da despesa") as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(screen.getByRole("button", { name: "Salvar despesa" })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("Descrição (opcional)"), { target: { value: "Almoço na estrada" } });
    expect(select.value).toBe("alimentacao");
    fireEvent.change(screen.getByPlaceholderText("Valor (R$)"), { target: { value: "6000" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar despesa" }));
    await waitFor(() => expect(addExpense).toHaveBeenCalledWith("trip-1", expect.objectContaining({ category: "alimentacao", value: 60 })));
  });
});

describe("ExpenseTab - inclusão offline", () => {
  it("mostra o lançamento novo e depois o registro confirmado sem duplicar", () => {
    const expense = {id:"new-expense",tripId:"trip-1",category:"pedagio" as const,description:"Pedágio local",value:75,date:"2026-12-09"};
    const pending = pendingExpenseChanges([{id:"q-add",type:"addExpense",createdAt:"2026-12-09",payload:{id:expense.id,trip_id:expense.tripId,category:expense.category,description:expense.description,value:expense.value,date:expense.date,receipt_url:"data:image/png;base64,AAAA"}}]);
    const props = {trip:tripBase,isOpen:true,showForm:false,setShowForm:vi.fn(),addExpense:vi.fn(),updateExpense:vi.fn(),deleteExpense:vi.fn()};
    const view = render(<ExpenseTab {...props} pendingChanges={pending}/>);
    expect(screen.getByText("Pedágio local")).toBeInTheDocument();
    expect(screen.getByText("Inclusão pendente de sincronização")).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Editar despesa"})).toBeDisabled();
    expect(screen.getByRole("button",{name:"Excluir despesa"})).toBeDisabled();
    expect(JSON.stringify(pending)).not.toContain("base64");
    const confirmed = {...tripBase,expenses:[expense]};
    view.rerender(<ExpenseTab {...props} trip={confirmed} pendingChanges={pending}/>);
    expect(screen.getAllByText("Pedágio local")).toHaveLength(1);
    view.rerender(<ExpenseTab {...props} trip={confirmed} pendingChanges={[]}/>);
    expect(screen.getAllByText("Pedágio local")).toHaveLength(1);
    expect(screen.queryByText("Inclusão pendente de sincronização")).not.toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Editar despesa"})).toBeEnabled();
  });

  it("não envia duas inclusões durante a mesma gravação", async () => {
    let finish!: () => void;
    const addExpense = vi.fn(() => new Promise<void>(resolve => {finish=resolve;}));
    render(<ExpenseTab trip={tripBase} isOpen showForm setShowForm={vi.fn()} addExpense={addExpense} updateExpense={vi.fn()} deleteExpense={vi.fn()}/>);
    fireEvent.change(screen.getByLabelText("Categoria da despesa"),{target:{value:"pedagio"}});
    fireEvent.change(screen.getByPlaceholderText("Valor (R$)"),{target:{value:"7500"}});
    const form = screen.getByRole("button",{name:"Salvar despesa"}).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(addExpense).toHaveBeenCalledTimes(1);
    await act(async()=>{finish();});
  });
});
