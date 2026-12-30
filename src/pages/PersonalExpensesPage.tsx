import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRef, useState } from "react";
import { formatISO } from "date-fns/formatISO";
import { useApp } from "@/context/app-context";
import { Link, useNavigate } from "react-router-dom";
import { PERSONAL_EXPENSE_LABELS, PersonalExpenseCategory } from "@/types";
import { appPath } from "@/lib/routes";
import { formatCurrency, formatDate } from "@/lib/calculations";
import { FontAwesomeIcon, iconArrowLeft, iconLoader2, iconPlus, iconTrash2, iconWallet } from "@/lib/icons";
import { createSupportRequestPath } from "@/features/help/supportRequestOptions";

const PersonalExpensesPage = () => {
  const { getActiveTrips, deletePersonalExpense } = useApp();
  const navigate = useNavigate();
  const activeTrips = getActiveTrips();
  const activeTrip = activeTrips.length > 0 ? activeTrips[0] : undefined;
  if (!activeTrip) {
    return (
      <div className="min-h-screen bg-background pb-44 flex flex-col items-center justify-center px-6 text-center">
        <FontAwesomeIcon icon={iconWallet} className="w-16 h-16 text-muted-foreground mb-4" />
        <h2 className="text-lg font-bold mb-2">Nenhuma viagem ativa</h2>
        <p className="text-sm text-muted-foreground mb-6">
          Inicie uma viagem para registrar seus gastos pessoais como alimentação, banho e pernoite.
        </p>
        <button onClick={() => navigate("/")} className="gradient-profit text-primary-foreground rounded-xl px-6 py-3 font-bold text-sm">
          Ir para o Início
        </button>
      </div>
    );
  }

  const personalExpenses = activeTrip.personalExpenses || [];
  const total = personalExpenses.reduce((s, e) => s + e.value, 0);

  return (
    <div className="min-h-screen bg-background pb-44">
      <header className="px-4 pt-6 pb-4 flex items-center gap-3">
        <button aria-label="Voltar ao início" onClick={() => navigate("/")} className="p-2 rounded-lg bg-secondary hover:bg-accent transition-colors">
          <FontAwesomeIcon icon={iconArrowLeft} className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-bold">Diário de Gastos</h1>
          <p className="text-[10px] text-muted-foreground">Gastos pessoais da viagem ativa</p>
        </div>
      </header>

      <div className="px-4 space-y-4">
        {/* Total card */}
        <div className="gradient-card rounded-xl p-4 text-center">
          <p className="text-xs text-muted-foreground uppercase tracking-widest mb-1">Total Gastos Pessoais</p>
          <p aria-live="polite" className="text-2xl font-black font-mono text-warning">{formatCurrency(total)}</p>
        </div>

        {/* List */}
        <ul aria-label="Gastos da viagem" className="space-y-2">
          {personalExpenses.map((pe) => (
            <li key={pe.id} className="gradient-card rounded-lg p-3 flex items-center justify-between gap-2">
              <div className="min-w-0 break-words">
                <p className="text-sm font-medium">{pe.description}</p>
                <p className="text-xs text-muted-foreground">
                  {PERSONAL_EXPENSE_LABELS[pe.category as PersonalExpenseCategory]} • {formatDate(pe.date)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-sm font-bold font-mono text-warning">{formatCurrency(pe.value)}</span>
                <button aria-label={"Excluir gasto " + pe.description} onClick={() => deletePersonalExpense(activeTrip.id, pe.id)} className="p-1">
                  <FontAwesomeIcon icon={iconTrash2} className="w-3.5 h-3.5 text-expense" />
                </button>
              </div>
            </li>
          ))}
        </ul>

        <PersonalExpenseEntry key={activeTrip.id} tripId={activeTrip.id} />
      </div>
    </div>
  );
};

type EntryState = "closed" | "editing" | "saving" | "unconfirmed" | "refreshing" | "compare";

function PersonalExpenseEntry({ tripId }: { tripId: string }) {
  const { addPersonalExpense, refreshData } = useApp();
  const [state, setState] = useState<EntryState>("closed");
  const busy = useRef(false);
  const [checkError, setCheckError] = useState("");
  const [cat, setCat] = useState<PersonalExpenseCategory>("almoco_janta");
  const [desc, setDesc] = useState("");
  const [value, setValue] = useState("");
  const [date, setDate] = useState("");

  const open = () => {
    // O diário pode ter ficado aberto durante a virada do dia.
    if (!date) setDate(formatISO(new Date(), { representation: "date" }));
    setState("editing");
  };

  const close = () => {
    setDate("");
    setCheckError("");
    setDesc("");
    setValue("");
    setState("closed");
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    // Dois eventos podem chegar antes de o React desabilitar o botão.
    if (busy.current || state !== "editing" || !value) return;
    busy.current = true;
    setState("saving");
    try {
      const result = await addPersonalExpense(tripId, {
        category: cat,
        description: desc.trim() || PERSONAL_EXPENSE_LABELS[cat],
        value: parseFloat(value),
        date,
      });
      if (result === "saved" || result === "queued") close();
      else setState(result === "invalid" ? "editing" : "unconfirmed");
    } catch {
      setState("unconfirmed");
    } finally {
      busy.current = false;
    }
  };

  const checkList = async () => {
    if (busy.current || (state !== "unconfirmed" && state !== "compare")) return;
    if (!navigator.onLine) {
      setState("unconfirmed");
      setCheckError("Sem sinal. Atualize a lista quando a conexão voltar.");
      return;
    }
    busy.current = true;
    setState("refreshing");
    setCheckError("");
    try {
      await refreshData({ throwOnError: true });
      // A consulta, por si só, não identifica qual lançamento corresponde ao rascunho.
      setState("compare");
    } catch {
      setState("unconfirmed");
      setCheckError("Não foi possível atualizar a lista. O gasto pode ter sido salvo.");
    } finally {
      busy.current = false;
    }
  };

  if (state === "closed") {
    return (
      <button onClick={open}
        className="w-full border border-dashed border-border rounded-lg p-3 flex items-center justify-center gap-2 text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors text-sm font-medium">
        <FontAwesomeIcon icon={iconPlus} className="w-4 h-4" /> Novo Gasto Pessoal
      </button>
    );
  }

  const saving = state === "saving";
  const refreshing = state === "refreshing";
  const comparing = state === "compare";
  const reviewing = state === "unconfirmed" || refreshing || comparing;
  return (
    <form onSubmit={handleSubmit} aria-label="Gasto pessoal" aria-busy={saving || refreshing}
      className="gradient-card rounded-xl p-4 space-y-3">
      {reviewing ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-2 border-l-4 border-warning pl-3 text-sm">
            <p className="font-bold">{comparing ? "Compare com a lista" : "Gasto sem confirmação"}</p>
            <Link to={appPath(createSupportRequestPath("problema"))} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center px-1 underline underline-offset-4">Suporte</Link>
            {comparing ? (
              <p role="status">Descartar só remove o rascunho.</p>
            ) : (
              <p role="alert">{checkError || "Confira a lista antes de repetir."}</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <button type="button" disabled={refreshing} onClick={checkList}
              className="min-h-12 rounded-lg bg-primary px-2 font-bold text-primary-foreground">
              {refreshing ? "Atualizando…" : "Atualizar lista"}
            </button>
            <button type="button" disabled={refreshing} onClick={close} className="min-h-12 rounded-lg bg-secondary px-2 font-medium">
              Descartar rascunho
            </button>
          </div>
          <div role="group" aria-label="Rascunho" className="rounded-lg bg-secondary/60 p-3 text-sm break-words">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="text-xs font-medium text-muted-foreground">Rascunho</span>
              <strong className="font-mono text-base">{formatCurrency(parseFloat(value))}</strong>
            </div>
            {desc.trim() && <p className="font-semibold">{desc.trim()}</p>}
            <p className="text-xs text-muted-foreground">{PERSONAL_EXPENSE_LABELS[cat]} · {formatDate(date)}</p>
          </div>
        </div>
      ) : (
        <fieldset disabled={saving} className="min-w-0 space-y-3">
          <Select value={cat} disabled={saving} onValueChange={value => {
            if (Object.hasOwn(PERSONAL_EXPENSE_LABELS, value)) setCat(value as PersonalExpenseCategory);
          }}>
            <SelectTrigger aria-label="Categoria" className="min-h-12 rounded-xl bg-card text-base">
              <SelectValue />
            </SelectTrigger>
            <SelectContent aria-label="Categoria" collisionPadding={12}
              className="z-[150] max-h-[min(22rem,var(--radix-select-content-available-height))] rounded-xl motion-reduce:!animate-none">
              {Object.entries(PERSONAL_EXPENSE_LABELS).map(([key, label]) => (
                <SelectItem key={key} value={key} className="min-h-12 cursor-pointer rounded-lg text-base data-[state=checked]:font-bold">
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <input aria-label="Descrição" placeholder="Descrição (opcional)" value={desc} onChange={e => setDesc(e.target.value)} className="input-field" />
          <div className="grid min-[400px]:grid-cols-2 gap-3">
            <input aria-label="Valor em reais" placeholder="Valor (R$)" type="number" step="0.01" value={value} onChange={e => setValue(e.target.value)} className="input-field min-w-0" />
            <input aria-label="Data do gasto" type="date" value={date} onChange={e => setDate(e.target.value)} className="input-field min-w-0" />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={saving}
              className="flex-1 min-h-12 gradient-profit text-primary-foreground rounded-lg text-sm font-bold transition-opacity disabled:opacity-80 motion-reduce:transition-none">
              {saving && <FontAwesomeIcon icon={iconLoader2} aria-hidden="true" className="mr-2 motion-safe:animate-spin" />}
              {saving ? "Salvando…" : "Salvar"}
            </button>
            <button type="button" disabled={saving} onClick={() => setState("closed")} className="px-4 min-h-12 bg-secondary rounded-lg text-sm font-medium">
              Cancelar
            </button>
          </div>
        </fieldset>
      )}
    </form>
  );
}

export default PersonalExpensesPage;
