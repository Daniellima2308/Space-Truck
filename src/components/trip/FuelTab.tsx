import { formatISO } from "date-fns/formatISO";
import { useRef, useState } from "react";
import { projectFuelingCreations, type PendingFuelingCreation } from "@/lib/pendingExpenseChanges";
import { Trip, Fueling } from "@/types";
import { formatCurrency, formatNumber } from "@/lib/calculations";
import { ReceiptUpload } from "@/components/ReceiptUpload";
import { DeleteConfirmDialog } from "@/components/trip/DeleteConfirmDialog";
import { FontAwesomeIcon, iconFuel, iconDroplets, iconLoader2, iconPencil, iconTrash2, iconPlus } from "@/lib/icons";
import { estimateTankCapacity, litersAboveTankEstimate, type TankCapacityEstimate } from "@/lib/tankCapacity";
import { getAverageSanityWarning } from "@/lib/fieldValidation";
import { TankCapacityCard } from "@/components/trip/TankCapacityCard";
import { isPartialCountedInClosedCycle } from "@/lib/fueling";

interface FuelTabProps {
  trip: Trip;
  /** Todos os abastecimentos do veículo, pra estimar o tanque. */
  vehicleFuelings?: Fueling[];
  pendingCreations?: readonly PendingFuelingCreation[];
  isOpen: boolean;
  addFueling: (tripId: string, f: Omit<Fueling, "id" | "tripId" | "pricePerLiter" | "average">) => Promise<void>;
  updateFueling: (tripId: string, fuelingId: string, f: Omit<Fueling, "id" | "tripId" | "pricePerLiter" | "average">) => Promise<void>;
  deleteFueling: (tripId: string, fuelingId: string) => Promise<void>;
}

function FuelForm({
  initial,
  onSubmit,
  onCancel,
  isEdit,
  isSubmitting,
  tankEstimate,
  vehicleFuelings = [],
}: {
  initial?: Partial<Fueling>;
  onSubmit: (data: Omit<Fueling, "id" | "tripId" | "pricePerLiter" | "average">) => Promise<void>;
  onCancel: () => void;
  isEdit: boolean;
  isSubmitting: boolean;
  tankEstimate?: TankCapacityEstimate | null;
  vehicleFuelings?: Fueling[];
}) {
  const valueInputRef = useRef<HTMLInputElement | null>(null);
  const litersInputRef = useRef<HTMLInputElement | null>(null);
  const kmInputRef = useRef<HTMLInputElement | null>(null);
  const [station, setStation] = useState(initial?.stationName || "");
  const [value, setValue] = useState(
    initial?.totalValue != null ? formatCurrency(initial.originalTotalValue ?? initial.totalValue) : "",
  );
  const [liters, setLiters] = useState(initial?.liters != null ? String(initial.liters).replace(".", ",") : "");
  const [kmCur, setKmCur] = useState(
    initial?.kmCurrent != null
      ? Number(initial.kmCurrent).toLocaleString("pt-BR", { maximumFractionDigits: 0 })
      : "",
  );
  const [date, setDate] = useState(() => initial?.date || formatISO(new Date(), { representation: "date" }));
  // Pergunta sempre, sem chavinha esquecida (Daniel, 2026-12-16):
  // lançamento novo nasce sem escolha e só salva depois de tocar
  // num dos dois botões. Na edição, o valor já gravado vem marcado
  // (é o registro dele, não um chute) e dá pra trocar.
  const [fullTank, setFullTank] = useState<boolean | undefined>(
    initial?.fullTank,
  );
  const [receiptUrl, setReceiptUrl] = useState<string | undefined>(initial?.receiptUrl);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [sanityConfirmed, setSanityConfirmed] = useState(false);

  const moveCaretToEnd = (inputRef: React.RefObject<HTMLInputElement | null>) => {
    const input = inputRef.current;
    if (!input) return;
    const cursorPosition = input.value.length;
    input.setSelectionRange(cursorPosition, cursorPosition);
  };

  const parseCurrencyInputValue = (input: string): number => {
    if (!input.trim()) return 0;
    const sanitized = input.replace(/[^\d,.-]/g, "");
    const normalized = sanitized.includes(",")
      ? sanitized.replace(/\./g, "").replace(",", ".")
      : sanitized.replace(/\.(?=.*\.)/g, "");
    return Number(normalized);
  };

  const formatCurrencyInputValue = (input: string): string => {
    const digitsOnly = input.replace(/\D/g, "");
    if (!digitsOnly) return "";
    return formatCurrency(Number(digitsOnly) / 100);
  };

  const parseDecimalPtBrValue = (input: string): number => {
    if (!input.trim()) return 0;
    const normalized = input.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
    return Number(normalized);
  };

  const formatLitersInputValue = (input: string): string => {
    const sanitized = input.replace(/[^\d.,]/g, "").replace(/\./g, ",");
    if (!sanitized) return "";

    const [integerPartRaw, ...fractionParts] = sanitized.split(",");
    const hasSeparator = sanitized.includes(",");
    const integerPart = integerPartRaw.replace(/^0+(?=\d)/, "") || "0";
    const fractionPart = fractionParts.join("").slice(0, 2);

    if (!hasSeparator) return integerPartRaw ? integerPart : "";
    return `${integerPart},${fractionPart}`;
  };

  const formatKmIntegerInput = (input: string): string => {
    const digitsOnly = input.replace(/\D/g, "");
    if (!digitsOnly) return "";
    return Number(digitsOnly).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  };

  const parseKmInputValue = (input: string): number => {
    const digitsOnly = input.replace(/\D/g, "");
    if (!digitsOnly) return 0;
    return Number(digitsOnly);
  };

  const calcPricePerLiter = () => {
    const v = parseCurrencyInputValue(value);
    const l = parseDecimalPtBrValue(liters);
    if (v > 0 && l > 0) return formatCurrency(v / l);
    return "";
  };

  const submitLabel = isEdit ? "Atualizar abastecimento" : "Salvar abastecimento";
  const pendingLabel = isEdit ? "Atualizando..." : "Salvando...";

  const litersNow = parseDecimalPtBrValue(liters);
  const kmNow = parseKmInputValue(kmCur);
  const sanityWarnings: string[] = [];
  if (litersAboveTankEstimate(litersNow, tankEstimate ?? null) && tankEstimate) {
    sanityWarnings.push(
      `Tu lançou ${formatNumber(litersNow)} litros, mas teu tanque é de uns ${tankEstimate.estimatedLiters}. Confere se não foi dedo a mais. Se for dois tanques, confirma aí embaixo e salva.`,
    );
  }
  if (fullTank === true && kmNow > 0 && litersNow > 0) {
    const previousFull = [...vehicleFuelings]
      .filter((f) => f.fullTank && f.kmCurrent > 0 && f.kmCurrent < kmNow && f.id !== initial?.id)
      .sort((a, b) => b.kmCurrent - a.kmCurrent)[0];
    if (previousFull) {
      const segmentLiters =
        vehicleFuelings
          .filter((f) => f.kmCurrent > previousFull.kmCurrent && f.kmCurrent < kmNow && f.id !== initial?.id)
          .reduce((sum, f) => sum + f.liters, 0) + litersNow;
      const averageWarning = getAverageSanityWarning(kmNow - previousFull.kmCurrent, segmentLiters);
      if (averageWarning) sanityWarnings.push(averageWarning);
    }
  }
  const needsSanityConfirm = sanityWarnings.length > 0 && !sanityConfirmed;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!station || !value || !liters || !kmCur || fullTank === undefined || isSubmitting || receiptBusy || needsSanityConfirm) return;

    const totalValue = parseCurrencyInputValue(value);
    const litersValue = parseDecimalPtBrValue(liters);
    const kmCurrent = parseKmInputValue(kmCur);

    if (!(totalValue > 0) || !(litersValue > 0) || !(kmCurrent > 0)) return;

    await onSubmit({
      stationName: station,
      totalValue,
      liters: litersValue,
      kmCurrent,
      date,
      fullTank,
      receiptUrl,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="gradient-card rounded-xl p-4 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <input placeholder="Nome do Posto" value={station} onChange={(e) => setStation(e.target.value)} className="input-field col-span-2" disabled={isSubmitting} />
        <input
          ref={valueInputRef}
          placeholder="Valor Total (R$)"
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(formatCurrencyInputValue(e.target.value))}
          onFocus={() => {
            if (!value.trim()) setValue(formatCurrency(0));
            requestAnimationFrame(() => moveCaretToEnd(valueInputRef));
          }}
          onBlur={() => {
            if (parseCurrencyInputValue(value) <= 0) setValue("");
          }}
          className="input-field"
          disabled={isSubmitting}
        />
        <input
          ref={litersInputRef}
          placeholder="Litros"
          type="text"
          inputMode="decimal"
          value={liters}
          onChange={(e) => { setLiters(formatLitersInputValue(e.target.value)); setSanityConfirmed(false); }}
          onFocus={() => requestAnimationFrame(() => moveCaretToEnd(litersInputRef))}
          className="input-field"
          disabled={isSubmitting}
        />
        <input
          ref={kmInputRef}
          placeholder="Odômetro Atual (KM)"
          type="text"
          inputMode="numeric"
          value={kmCur}
          onChange={(e) => { setKmCur(formatKmIntegerInput(e.target.value)); setSanityConfirmed(false); }}
          onFocus={() => requestAnimationFrame(() => moveCaretToEnd(kmInputRef))}
          className="input-field"
          disabled={isSubmitting}
        />
        <input aria-label="Data do abastecimento" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-field" disabled={isSubmitting} />
      </div>
      {calcPricePerLiter() && (
        <div className="flex items-center gap-2 px-1 py-1.5 rounded-md bg-profit/10">
          <FontAwesomeIcon icon={iconFuel} className="w-3.5 h-3.5 text-profit" />
          <span className="text-xs font-semibold text-profit">Preço/L: {calcPricePerLiter()}</span>
        </div>
      )}
      <div className="py-1">
        <p className="text-sm font-bold text-foreground">
          Foi tanque cheio?
        </p>
        <p className="text-xs font-semibold text-muted-foreground">
          Isso decide se a média fecha. Escolhe um pra salvar.
        </p>
        <div
          className="mt-2 grid grid-cols-2 gap-2"
          role="group"
          aria-label="Foi tanque cheio ou parcial?"
        >
          {(
            [
              { value: true, label: "Enchi o tanque" },
              { value: false, label: "Foi parcial" },
            ] as const
          ).map((option) => {
            const selected = fullTank === option.value;
            return (
              <button
                key={option.label}
                type="button"
                data-testid={
                  option.value ? "fuel-tank-full" : "fuel-tank-partial"
                }
                aria-pressed={selected}
                disabled={isSubmitting}
                onClick={() => { setFullTank(option.value); setSanityConfirmed(false); }}
                className={`flex min-h-[52px] items-center justify-center rounded-xl border px-3 text-base font-bold transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50 ${
                  selected
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border text-muted-foreground hover:bg-foreground/[0.06]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
      {kmCur.trim() !== "" && kmNow === 0 && (
        <p className="rounded-xl bg-amber-500/10 p-3 text-sm text-foreground" role="alert">
          O km do painel precisa ser maior que zero. Confere o número aí.
        </p>
      )}
      {sanityWarnings.length > 0 && (
        <div className="rounded-xl bg-amber-500/10 p-3 text-sm text-foreground" role="alert">
          {sanityWarnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
          <button
            type="button"
            aria-pressed={sanityConfirmed}
            onClick={() => setSanityConfirmed((v) => !v)}
            className={`mt-2 flex min-h-[48px] w-full items-center justify-center rounded-xl border px-3 text-base font-bold ${sanityConfirmed ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground"}`}
          >
            {sanityConfirmed ? "Conferi, é isso mesmo" : "Conferi os números, pode salvar"}
          </button>
        </div>
      )}
      <ReceiptUpload value={receiptUrl} onChange={setReceiptUrl} onBusyChange={setReceiptBusy} disabled={isSubmitting} />
      <div className="flex gap-2">
        <button type="submit" disabled={isSubmitting || receiptBusy || fullTank === undefined || needsSanityConfirm} className="flex-1 gradient-profit text-primary-foreground rounded-lg py-2.5 text-sm font-bold min-h-[44px] disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2">{isSubmitting && <FontAwesomeIcon icon={iconLoader2} className="w-4 h-4 animate-spin" />}{isSubmitting ? pendingLabel : submitLabel}</button>
        <button type="button" onClick={onCancel} disabled={isSubmitting} className="px-4 py-2.5 bg-secondary rounded-lg text-sm font-medium min-h-[44px] disabled:opacity-60 disabled:cursor-not-allowed">Cancelar</button>
      </div>
    </form>
  );
}

export function FuelTab({ trip, vehicleFuelings, isOpen, addFueling, updateFueling, deleteFueling, pendingCreations = [] }: Readonly<FuelTabProps>) {
  const baseVehicleFuelings = vehicleFuelings ?? trip.fuelings;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showNewForm, setShowNewForm] = useState(false);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [fuelingToDelete, setFuelingToDelete] = useState<Fueling | null>(null);
  const [isDeletingFueling, setIsDeletingFueling] = useState(false);
  const addingFueling = useRef(false);
  const { visible: projected, pendingIds } = projectFuelingCreations(trip.fuelings, pendingCreations, trip.id);
  const allVehicleFuelings = [
    ...baseVehicleFuelings.filter(
      (fueling) => !trip.fuelings.some((own) => own.id === fueling.id),
    ),
    ...projected,
  ];
  const tankEstimate = estimateTankCapacity(allVehicleFuelings);
  const visible = [...projected].sort(
    (a, b) =>
      a.kmCurrent - b.kmCurrent ||
      (a.date || "").localeCompare(b.date || "") ||
      a.id.localeCompare(b.id),
  );

  const handleAdd = async (data: Omit<Fueling, "id" | "tripId" | "pricePerLiter" | "average">) => {
    if (addingFueling.current) return;
    addingFueling.current = true;
    try {
      setSubmittingKey("new");
      await addFueling(trip.id, data);
      setShowNewForm(false);
    } catch {
      // A mutação já exibiu o erro; manter formulário e comprovante para recuperação.
    } finally {
      addingFueling.current = false;
      setSubmittingKey(null);
    }
  };

  const handleUpdate = async (fuelingId: string, data: Omit<Fueling, "id" | "tripId" | "pricePerLiter" | "average">) => {
    if (pendingIds.has(fuelingId)) return;
    try {
      setSubmittingKey(fuelingId);
      await updateFueling(trip.id, fuelingId, data);
      setExpandedId(null);
    } catch {
      // A mutação já exibiu o erro; manter formulário e comprovante para recuperação.
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleDeleteFueling = async () => {
    if (!fuelingToDelete || isDeletingFueling || pendingIds.has(fuelingToDelete.id)) return;

    try {
      setIsDeletingFueling(true);
      await deleteFueling(trip.id, fuelingToDelete.id);
      setFuelingToDelete(null);
    } finally {
      setIsDeletingFueling(false);
    }
  };

  return (
    <>
    <div className="space-y-3">
      {tankEstimate && <TankCapacityCard estimate={tankEstimate} fuelings={allVehicleFuelings} />}
      {pendingIds.size > 0 && <output className="block text-xs text-muted-foreground rounded-lg border border-border p-3">Abastecimentos salvos no celular. Aguardando sincronização. Média, rateio, odômetro e totais serão atualizados após a confirmação.</output>}
      {visible.length === 0 && (
        <div className="gradient-card rounded-xl border border-dashed border-border/70 p-4">
          <p className="text-sm font-semibold text-foreground">Ainda não há abastecimento lançado.</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Quando entrar o primeiro abastecimento, o Space Truck começa a montar média, custo e uma leitura mais fiel da viagem.
          </p>
        </div>
      )}

      {visible.map((f: Fueling) => {
        const isFullTank = f.fullTank ?? false;
        const isProrated = f.allocatedValue != null && f.originalTotalValue != null;
        const displayValue = isProrated ? f.allocatedValue! : f.totalValue;
        const isPending = pendingIds.has(f.id);
        const isExpanded = expandedId === f.id && !isPending;

        return (
          <div key={f.id} className="space-y-0">
            <div className={`gradient-card p-4 ${isExpanded ? "rounded-t-2xl" : "rounded-2xl"}`}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="flex items-center gap-2.5">
                  <div className={`p-1.5 rounded-md ${isFullTank ? "bg-profit/15" : "bg-warning/15"}`}>
                    {isFullTank ? <FontAwesomeIcon icon={iconFuel} className="w-4 h-4 text-profit" /> : <FontAwesomeIcon icon={iconDroplets} className="w-4 h-4 text-warning" />}
                  </div>
                  <div>
                    <p className="text-[17px] font-bold leading-tight">{f.stationName}</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-muted-foreground">{formatNumber(f.liters)} L · R$ {formatNumber(f.pricePerLiter)}/L · km {f.kmCurrent.toLocaleString("pt-BR")}</p>
                    {isPending && <p className="text-xs text-muted-foreground">Inclusão pendente de sincronização</p>}
                    {!isPending && (() => {
                      const freightKms = trip.freights.map((fr) => fr.kmInitial).filter((k: number) => k > 0);
                      const firstFuelingKm = trip.fuelings[0]?.kmCurrent ?? f.kmCurrent;
                      const tripStartKm = freightKms.length > 0 ? Math.min(...freightKms, firstFuelingKm) : firstFuelingKm;
                      const fIdx = trip.fuelings.findIndex((fu: Fueling) => fu.id === f.id);
                      const isInitialFueling = fIdx === 0 || f.kmCurrent === tripStartKm;
                      if (isInitialFueling && f.average > 0) {
                        return (
                          <p className="text-xs font-semibold text-profit flex items-center gap-1">
                            Média do trecho: {formatNumber(f.average)} km/l
                            <span
                              title="Média calculada comparando este tanque cheio com o último tanque cheio válido do veículo"
                              className="cursor-help text-muted-foreground"
                              aria-label="Informação sobre a média"
                            >
                              Info
                            </span>
                          </p>
                        );
                      }
                      if (isInitialFueling && isFullTank && f.average === 0) {
                        return (
                          <div>
                            <p className="text-xs font-semibold text-info">Marco Zero</p>
                            <p className="text-[10px] italic text-muted-foreground">A média ainda não aparece porque falta um tanque cheio anterior válido para comparar KM e litros.</p>
                          </div>
                        );
                      }
                      if (isFullTank && f.average > 0) {
                        return <p className="text-xs font-semibold text-profit">Média do trecho: {formatNumber(f.average)} km/l</p>;
                      }
                      if (!isFullTank) {
                        // Ciclo válido pelo domínio: base antes, fechamento
                        // com média depois — pode estar na viagem seguinte.
                        const cycleClosed = isPartialCountedInClosedCycle(
                          f,
                          allVehicleFuelings,
                        );
                        return cycleClosed ? (
                          <p className="text-xs font-semibold text-profit">Parcial já contado na média do trecho que fechou depois.</p>
                        ) : (
                          <p className="text-xs text-warning">Este lançamento entrou no custo, mas a média só fecha depois de um tanque cheio válido.</p>
                        );
                      }
                      return null;
                    })()}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-extrabold tabular-nums text-expense">{formatCurrency(displayValue)}</span>
                  {isOpen && (
                    <>
                      <button onClick={() => setExpandedId(isExpanded ? null : f.id)} disabled={isPending} aria-label="Editar abastecimento" className="flex min-h-12 min-w-12 items-center justify-center disabled:opacity-50">
                        <FontAwesomeIcon icon={iconPencil} className={`w-3.5 h-3.5 transition-colors ${isExpanded ? "text-primary-text" : "text-muted-foreground hover:text-foreground"}`} />
                      </button>
                      <button onClick={() => setFuelingToDelete(f)} disabled={isPending} className="flex min-h-12 min-w-12 items-center justify-center disabled:opacity-50" aria-label="Excluir abastecimento"><FontAwesomeIcon icon={iconTrash2} className="w-3.5 h-3.5 text-expense" /></button>
                    </>
                  )}
                </div>
              </div>
              {!isPending && isProrated && (
                <div className="mt-2 px-2 py-1.5 rounded-md bg-accent/50 border border-border/50">
                  <p className="text-[10px] text-muted-foreground leading-tight">
                    Este abastecimento cruzou mais de uma viagem. Nesta viagem ficou <span className="font-semibold">{formatCurrency(displayValue)}</span>. Total pago na bomba: <span className="font-semibold">{formatCurrency(f.originalTotalValue!)}</span>.
                  </p>
                </div>
              )}
            </div>
            {isExpanded && (
              <div className="border border-t-0 border-border rounded-b-lg overflow-hidden">
                <FuelForm tankEstimate={tankEstimate} vehicleFuelings={allVehicleFuelings}
                  initial={f}
                  isEdit
                  isSubmitting={submittingKey === f.id}
                  onSubmit={(data) => handleUpdate(f.id, data)}
                  onCancel={() => setExpandedId(null)}
                />
              </div>
            )}
          </div>
        );
      })}
      {isOpen && (showNewForm ? (
        <FuelForm tankEstimate={tankEstimate} vehicleFuelings={allVehicleFuelings} isEdit={false} isSubmitting={submittingKey === 'new'} onSubmit={handleAdd} onCancel={() => setShowNewForm(false)} />
      ) : (
        <button onClick={() => setShowNewForm(true)}
          className="w-full border border-dashed border-border rounded-lg p-3 flex items-center justify-center gap-2 text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors text-sm font-medium min-h-[44px]">
          <FontAwesomeIcon icon={iconPlus} className="w-4 h-4" /> Adicionar abastecimento
        </button>
      ))}
    </div>
    <DeleteConfirmDialog
      open={!!fuelingToDelete}
      onOpenChange={(open) => {
        if (!open && !isDeletingFueling) setFuelingToDelete(null);
      }}
      onConfirm={handleDeleteFueling}
      title="Excluir abastecimento?"
      description={fuelingToDelete?.allocatedValue != null && fuelingToDelete?.originalTotalValue != null
        ? "Esse abastecimento também ajustou custos de outras viagens. Ao excluir, o app vai retirar esses ajustes, refazer a média e revisar o odômetro do veículo."
        : "Ao excluir, o app remove este lançamento, refaz a média que depender dele e revisa o odômetro do veículo."}
      isLoading={isDeletingFueling}
    />
    </>
  );
}
