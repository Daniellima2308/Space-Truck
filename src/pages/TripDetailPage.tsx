import { ReactNode, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "@/context/app-context";
import {
  getTripGrossRevenue,
  getTripGrossRevenueToDate,
  getTripNetRevenue,
  getTripNetRevenueToDate,
  getTripAverageConsumption,
  getTripCostPerKm,
  getTripCostPerKmToDate,
  getTripProfitPerKm,
  getTripProfitPerKmToDate,
  getTripKmBasisToDate,
  getTripKmBasisTotal,
  getTripTotalCommissions,
  getTripTotalCommissionsToDate,
  getTripTotalExpenses,
  getTripTotalPersonalExpenses,
  getTripFreightEstimatedKmTotal,
  getTripFinalDistanceSnapshot,
  getEmptyKmStatus,
  formatCurrency,
  formatNumber,
} from "@/lib/calculations";
import { exportSingleTripPdf } from "@/lib/exportPdf";
import { FinishTripModal } from "@/components/FinishTripModal";
import { TripHeroCard } from "@/components/TripHeroCard";
import { FreightTab } from "@/components/trip/FreightTab";
import { FuelTab } from "@/components/trip/FuelTab";
import { ExpenseTab } from "@/components/trip/ExpenseTab";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Trip } from "@/types";
import { getCurrentFreight } from "@/lib/freightStatus";
import { DeleteConfirmDialog } from "@/components/trip/DeleteConfirmDialog";
import { FontAwesomeIcon, iconArrowLeft, iconFuel, iconMapPin, iconReceipt, iconGauge, iconDollarSign, iconTrendingUp, iconTrendingDown, iconTrash2, iconCheckCircle, iconCircleCheck, iconClock3, iconFileDown, iconRoute, iconSparkles, iconWallet, iconLoader2, iconMoreVertical } from "@/lib/icons";
import type { IconDefinition } from "@/lib/icons";

type Tab = "freights" | "fuel" | "expenses";
type InfoState = "LANÇADO" | "ATUAL" | "PREVISTO";

interface MetricDetail {
  title: string;
  value: string;
  description: string;
  lines?: Array<{ label: string; value: string }>;
}

const STATUS_STYLES: Record<InfoState, string> = {
  LANÇADO: "bg-profit/10 text-profit border-profit/30",
  ATUAL: "bg-warning/10 text-warning border-warning/30",
  PREVISTO: "bg-info/10 text-info border-info/30",
};

const STATUS_META: Record<
  InfoState,
  { label: string; hint: string; icon: IconDefinition }
> = {
  LANÇADO: {
    label: "Lançado",
    hint: "Conta feita com dados já registrados na viagem.",
    icon: iconCircleCheck,
  },
  ATUAL: {
    label: "Atual",
    hint: "Valor correto neste momento, mas ainda pode mudar.",
    icon: iconClock3,
  },
  PREVISTO: {
    label: "Previsto",
    hint: "Conta feita com base na rota estimada.",
    icon: iconSparkles,
  },
};

function computeSmartBanner(
  trip: Trip,
  hasRealKm: boolean,
  hasEstimatedKm: boolean,
  activeFreight: ReturnType<typeof getCurrentFreight>,
) {
  const hasFreight = trip.freights.length > 0;
  const hasFueling = trip.fuelings.length > 0;
  const hasExpenses = trip.expenses.length > 0;
  const hasCoreData = hasFreight || hasFueling || hasExpenses;
  const hasPlannedFreight = trip.freights.some(
    (freight) => freight.status === "planned",
  );
  const canFinishTrip = hasFreight && !activeFreight;

  if (!hasCoreData) {
    return {
      title: "Comece pelos lançamentos principais",
      message:
        "Cadastre um frete, abastecimento ou despesa para a viagem começar a fazer sentido nas contas.",
    };
  }

  if (activeFreight && hasRealKm) {
    return {
      title: "Viagem rodando com dados reais",
      message:
        "O trecho atual já usa KM lançado, então custo e lucro por KM ficaram mais fiéis ao que está acontecendo agora.",
    };
  }

  if (activeFreight && hasEstimatedKm) {
    return {
      title: "Viagem rodando com parte em previsão",
      message:
        "O Space Truck está usando a rota cadastrada até entrar mais KM real. Isso ajuda a acompanhar sem travar a operação.",
    };
  }

  if (hasPlannedFreight) {
    return {
      title: "Tem frete aguardando início",
      message:
        "Quando você iniciar o próximo trecho, o painel da viagem volta a mostrar progresso e previsão de chegada automaticamente.",
    };
  }

  if (canFinishTrip) {
    return {
      title: "Viagem pronta para fechar",
      message:
        "Os lançamentos principais já foram feitos. Se estiver tudo certo, você pode finalizar quando decidir encerrar a viagem.",
    };
  }

  return {
    title: "Faltam alguns lançamentos para enriquecer a leitura",
    message:
      "A viagem já começou, mas abastecimentos, despesas ou KM real deixam os números bem mais úteis para decidir o próximo passo.",
  };
}

const TripDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    data,
    finishTrip,
    deleteTrip,
    addFreight,
    updateFreight,
    deleteFreight,
    startFreight,
    completeFreight,
    addFueling,
    updateFueling,
    deleteFueling,
    addExpense,
    updateExpense,
    deleteExpense,
    pendingExpenseChanges,
    pendingFuelingCreations,
    pendingFreightCreations,
  } = useApp();
  const trip = data.trips.find((t) => t.id === id);
  const [tab, setTab] = useState<Tab>("freights");
  const [showForm, setShowForm] = useState(false);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [activeDetail, setActiveDetail] = useState<MetricDetail | null>(null);
  const [showTripReadingSheet, setShowTripReadingSheet] = useState(false);
  const [isFinishingTrip, setIsFinishingTrip] = useState(false);
  const [isDeletingTrip, setIsDeletingTrip] = useState(false);
  const [showDeleteTripDialog, setShowDeleteTripDialog] = useState(false);

  const commissionsByFreight = useMemo(
    () =>
      (trip?.freights ?? []).map((f) => ({
        label: `${f.origin} → ${f.destination}`,
        value: formatCurrency(f.commissionValue),
      })),
    [trip?.freights],
  );

  if (!trip) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-muted-foreground">
        Viagem não encontrada.
      </div>
    );
  }

  const vehicle = data.vehicles.find((v) => v.id === trip.vehicleId);
  const isOpen = trip.status === "open";

  const grossTotal = getTripGrossRevenue(trip);
  const grossToDate = getTripGrossRevenueToDate(trip);
  const commissionsTotal = getTripTotalCommissions(trip);
  const commissionsToDate = getTripTotalCommissionsToDate(trip);
  const netTotal = getTripNetRevenue(trip);
  const netToDate = getTripNetRevenueToDate(trip);
  const avgConsumption = getTripAverageConsumption(trip);
  const emptyKmStatus = getEmptyKmStatus(trip);
  const totalOperationalCosts = getTripTotalExpenses(trip);
  const personalExpenses = getTripTotalPersonalExpenses(trip);
  const fuelingCost = trip.fuelings.reduce(
    (sum, f) => sum + (f.allocatedValue ?? f.totalValue),
    0,
  );
  const otherExpenses = trip.expenses.reduce((sum, e) => sum + e.value, 0);

  const kmBasisToDate = getTripKmBasisToDate(trip, vehicle?.currentKm || 0);
  const kmBasisTotal = getTripKmBasisTotal(trip);
  const currentKmBasis = isOpen ? kmBasisToDate : kmBasisTotal;
  const freightEstimatedKmTotal = getTripFreightEstimatedKmTotal(trip);
  const finalDistanceSnapshot = getTripFinalDistanceSnapshot(trip);
  const operationMinFinishKm = Math.max(
    vehicle?.currentKm || 0,
    ...trip.fuelings.map((fueling) => fueling.kmCurrent || 0),
    ...trip.freights
      .filter((freight) => freight.status === "in_progress" || freight.status === "completed")
      .map((freight) => freight.kmInitial || 0),
  );
  const hasRealKm = currentKmBasis.source === "actual" && currentKmBasis.km > 0;
  const hasEstimatedKm =
    currentKmBasis.source === "estimated" && currentKmBasis.km > 0;
  const costKmTotal = kmBasisTotal.km > 0 ? getTripCostPerKm(trip) : 0;
  const costKmToDate = kmBasisToDate.km > 0 ? getTripCostPerKmToDate(trip, vehicle?.currentKm || 0) : 0;
  const profitKmTotal = kmBasisTotal.km > 0 ? getTripProfitPerKm(trip) : 0;
  const profitKmToDate =
    kmBasisToDate.km > 0 ? getTripProfitPerKmToDate(trip, vehicle?.currentKm || 0) : 0;

  const kmLabel = hasRealKm
    ? isOpen
      ? "KM até agora"
      : "KM rodado"
    : hasEstimatedKm
      ? isOpen
        ? "KM considerado até agora"
        : "KM previsto"
      : "KM da viagem";
  const kmState: InfoState = hasRealKm
    ? "LANÇADO"
    : hasEstimatedKm
      ? "PREVISTO"
      : "ATUAL";
  const kmText = hasRealKm
    ? isOpen
      ? "Trecho já rodado na operação atual."
      : "Trecho rodado de verdade."
    : hasEstimatedKm
      ? isOpen
        ? "Conta feita com a rota dos trechos já em andamento/concluídos."
        : "Distância da rota cadastrada."
      : "Aguardando dados da viagem.";

  const profitKmLabel = isOpen
    ? "Lucro/KM até agora"
    : hasRealKm
      ? "Lucro/KM real"
      : hasEstimatedKm
        ? "Lucro/KM previsto"
        : "Lucro/KM";
  const costKmLabel = isOpen
    ? "Custo/KM até agora"
    : hasRealKm
      ? "Custo/KM real"
      : hasEstimatedKm
        ? "Custo/KM previsto"
        : "Custo/KM";

  const revenueForBar = isOpen ? grossToDate : grossTotal;
  const commissionsForBar = isOpen ? commissionsToDate : commissionsTotal;
  const costForBar = totalOperationalCosts + commissionsForBar;
  const revenueShare = revenueForBar + costForBar > 0 ? Math.round((revenueForBar / (revenueForBar + costForBar)) * 100) : 0;
  const activeFreight = getCurrentFreight(trip);
  const smartBanner = computeSmartBanner(
    trip,
    hasRealKm,
    hasEstimatedKm,
    activeFreight,
  );

  const handleDeleteTrip = async () => {
    if (isDeletingTrip) return;

    try {
      setIsDeletingTrip(true);
      await deleteTrip(trip.id);
      navigate("/");
    } finally {
      setIsDeletingTrip(false);
    }
  };
  const tripLabel = vehicle
    ? `${vehicle.brand} ${vehicle.model}`
    : "Viagem em aberto";

  const plannedFreight = trip.freights.find(
    (freight) => freight.status === "planned",
  );

  const tripSituation = {
    title: "Situação da viagem",
    ...(activeFreight
      ? {
          headline: "Frete atual em andamento",
          summary:
            activeFreight.estimatedDistance > 0
              ? `Líquido até agora ${formatCurrency(netToDate)} • total previsto ${formatCurrency(netTotal)}.`
              : `Líquido até agora ${formatCurrency(netToDate)} • previsão do trecho ainda em ajuste.`,
          chips: [
            { label: "Líquido até agora", value: formatCurrency(netToDate) },
            { label: "Total previsto", value: formatCurrency(netTotal) },
          ],
        }
      : plannedFreight
        ? {
            headline: "Tem frete aguardando início",
            summary: `A viagem segue aberta e o próximo trecho ${plannedFreight.origin} → ${plannedFreight.destination} ainda não começou.`,
            chips: [
              { label: "Líquido até agora", value: formatCurrency(netToDate) },
              {
                label: "Próximo trecho",
                value: `${plannedFreight.origin} → ${plannedFreight.destination}`,
              },
            ],
          }
        : trip.freights.length > 0 ||
            trip.fuelings.length > 0 ||
            trip.expenses.length > 0
          ? {
              headline: "Viagem pronta para fechar",
              summary:
                "Os lançamentos principais já entraram. Se estiver tudo certo, você já pode finalizar quando quiser.",
              chips: [
                {
                  label: "Resultado até agora",
                  value: formatCurrency(netToDate),
                },
                {
                  label: "Gastos lançados",
                  value: formatCurrency(totalOperationalCosts),
                },
              ],
            }
          : {
              headline: "Faltam lançamentos principais",
              summary:
                "Cadastre frete, abastecimento ou despesa para a viagem começar a mostrar uma leitura mais útil.",
              chips: [
                { label: "Fretes", value: `${trip.freights.length}` },
                {
                  label: "Lançamentos",
                  value: `${trip.fuelings.length + trip.expenses.length}`,
                },
              ],
            }),
  };

  const tripReadingItems = [
    {
      label: "Frete atual",
      value: activeFreight
        ? `${activeFreight.origin} → ${activeFreight.destination}`
        : "Sem frete em andamento",
      description: activeFreight
        ? "Olha só para o trecho em andamento e acompanha o que está acontecendo agora."
        : "Ele aparece quando algum trecho é iniciado.",
    },
    {
      label: "Viagem até agora",
      value: formatCurrency(netToDate),
      description:
        `Mostra a leitura parcial com o que já foi lançado e já está valendo na operação. Base de KM: ${
          kmBasisToDate.source === "actual"
            ? `${formatNumber(kmBasisToDate.km)} km reais já rodados`
            : kmBasisToDate.source === "estimated"
              ? `${formatNumber(kmBasisToDate.km)} km estimados só dos trechos em andamento/concluídos`
              : "sem KM suficiente no momento"
        }.`,
    },
    {
      label: "Total da viagem",
      value: formatCurrency(netTotal),
      description: isOpen
        ? `Projeta a viagem inteira, incluindo o que já está planejado para os próximos trechos. Base de KM: ${
            kmBasisTotal.source === "actual"
              ? `${formatNumber(kmBasisTotal.km)} km reais`
              : kmBasisTotal.source === "estimated"
                ? `${formatNumber(kmBasisTotal.km)} km previstos da viagem inteira`
                : "sem KM previsto suficiente"
          }.`
        : `Mostra só o consolidado final da operação. Base de KM: ${
            kmBasisTotal.source === "actual"
              ? `${formatNumber(kmBasisTotal.km)} km reais do fechamento`
              : kmBasisTotal.source === "estimated"
                ? `${formatNumber(kmBasisTotal.km)} km estimados`
                : "sem KM suficiente"
          }.${freightEstimatedKmTotal > 0 ? ` Previsão original cadastrada: ${formatNumber(freightEstimatedKmTotal)} km.` : ""}`,
    },
  ];

  const handleFinish = async ({
    km,
    allowPendingPlanned,
  }: {
    km: number;
    allowPendingPlanned: boolean;
  }) => {
    try {
      setIsFinishingTrip(true);
      const result = await finishTrip(trip.id, {
        arrivalKm: km,
        allowPendingPlanned,
      });
      if (!result.completed) return;
      setShowFinishModal(false);
      navigate("/");
    } finally {
      setIsFinishingTrip(false);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-44">
      <header className="px-4 pt-5 pb-1">
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <button
                onClick={() => navigate("/")}
                className="mt-0.5 rounded-[12px] p-2 transition-colors hover:bg-accent min-h-[48px] min-w-[48px]" aria-label="Voltar"
              >
                <FontAwesomeIcon icon={iconArrowLeft} className="h-5 w-5" />
              </button>
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Viagem
                </p>
                <h1 className="truncate text-xl font-black tracking-tight text-foreground sm:max-w-[28ch]">
                  {tripLabel}
                </h1>
                <div className="min-w-0 space-y-1.5">
                  {vehicle?.plate && (
                    <p className="truncate text-xs font-medium text-muted-foreground">
                      Placa {vehicle.plate}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="inline-flex min-h-[28px] items-center gap-1.5 rounded-[12px] border border-border bg-secondary px-2.5 py-1 font-bold text-secondary-foreground">
                      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${isOpen ? "bg-profit" : "bg-muted-foreground"}`} />
                      {isOpen ? "Viagem em andamento" : "Viagem finalizada"}
                    </span>
                    {trip.createdAt && (
                      <span className="tabular-nums truncate">
                        {new Date(trip.createdAt).toLocaleDateString("pt-BR")}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 sm:flex-nowrap">

              <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label="Mais ações da viagem"
                        disabled={isFinishingTrip || isDeletingTrip}
                        className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-[12px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <FontAwesomeIcon icon={iconMoreVertical} className="h-4 w-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="w-56 rounded-[12px]"
                    >
                      <DropdownMenuItem
                        onClick={() => exportSingleTripPdf(trip, data.vehicles)}
                        className="gap-2"
                      >
                        <FontAwesomeIcon icon={iconFileDown} className="h-4 w-4 text-muted-foreground" />
                        Exportar PDF
                      </DropdownMenuItem>
                      {isOpen && (
                        <DropdownMenuItem onClick={() => setShowFinishModal(true)} className="gap-2">
                          <FontAwesomeIcon icon={iconCheckCircle} className="h-4 w-4 text-muted-foreground" />
                          Finalizar viagem
                        </DropdownMenuItem>
                      )}
                      {isOpen && (<>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setShowDeleteTripDialog(true)}
                        className="gap-2 text-expense focus:text-expense"
                      >
                        {isDeletingTrip ? (
                          <FontAwesomeIcon icon={iconLoader2} className="h-4 w-4 animate-spin" />
                        ) : (
                          <FontAwesomeIcon icon={iconTrash2} className="h-4 w-4" />
                        )}
                        Excluir viagem
                      </DropdownMenuItem>
                      </>)}
                    </DropdownMenuContent>
                  </DropdownMenu>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => exportSingleTripPdf(trip, data.vehicles)}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-[12px] border border-border bg-card px-4 text-sm font-black text-foreground transition-colors hover:bg-secondary"
            >
              <FontAwesomeIcon icon={iconFileDown} className="h-4 w-4" /> PDF
            </button>
            {isOpen && (
              <button
                type="button"
                onClick={() => setShowFinishModal(true)}
                disabled={isFinishingTrip || isDeletingTrip}
                className="inline-flex min-h-[48px] flex-[1.4] items-center justify-center gap-2 rounded-[12px] bg-foreground px-4 text-sm font-black text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isFinishingTrip ? (
                  <FontAwesomeIcon icon={iconLoader2} className="h-4 w-4 animate-spin" />
                ) : (
                  <FontAwesomeIcon icon={iconCheckCircle} className="h-4 w-4" />
                )}
                Finalizar viagem
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="px-4 space-y-4">
        <section aria-label="Saldo da viagem" className="rounded-[12px] border border-border bg-card p-4 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.35)] dark:bg-gradient-to-b dark:from-card dark:to-background dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_16px_40px_-20px_rgba(0,0,0,0.8)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {isOpen ? "Quanto sobrou até agora" : "Quanto sobrou da viagem"}
          </p>
          <p className={`tabular-nums mt-1 text-[clamp(2rem,11vw,3rem)] font-black tracking-tighter ${(isOpen ? netToDate : netTotal) >= 0 ? "text-profit" : "text-expense"}`}>
            {(isOpen ? netToDate : netTotal) >= 0 ? "+" : "−"} {formatCurrency(Math.abs(isOpen ? netToDate : netTotal))}
          </p>
          <div className="mt-4 space-y-2" aria-label="Receita contra despesa">
            <div className="flex h-2.5 overflow-hidden rounded-[12px] bg-secondary" role="img" aria-label={`Bruto de frete ${formatCurrency(revenueForBar)}, custo ${formatCurrency(costForBar)}`}>
              <div className="bg-profit" style={{ width: `${revenueShare}%` }} />
              <div className="bg-expense" style={{ width: `${revenueForBar + costForBar > 0 ? 100 - revenueShare : 0}%` }} />
            </div>
            <div className="tabular-nums flex items-center justify-between text-sm font-semibold">
              <span className="text-profit">+ {formatCurrency(revenueForBar)}</span>
              <span className="text-expense">− {formatCurrency(costForBar)}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Bruto de frete</span><span>Saiu de custo</span>
            </div>
            <p className="tabular-nums text-xs text-muted-foreground">
              Do custo: comissão {formatCurrency(commissionsForBar)} · diesel {formatCurrency(fuelingCost)} · despesas {formatCurrency(otherExpenses)}
            </p>
            {personalExpenses > 0 && (
              <p className="tabular-nums text-xs text-muted-foreground">
                Diário de Gastos (fora do saldo da viagem): − {formatCurrency(personalExpenses)}
              </p>
            )}
          </div>
          {isOpen && (
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => { setTab("expenses"); setShowForm(true); document.getElementById("lancamentos")?.scrollIntoView?.({ behavior: "smooth" }); }}
                className="flex min-h-[56px] flex-1 items-center justify-center rounded-[12px] bg-primary px-4 text-base font-black shadow-[0_8px_24px_-8px_hsl(var(--primary)/0.7)] text-primary-foreground transition-opacity hover:opacity-90"
              >
                + Lançar gasto
              </button>
              <button
                type="button"
                onClick={() => { setTab("freights"); setShowForm(true); document.getElementById("lancamentos")?.scrollIntoView?.({ behavior: "smooth" }); }}
                className="flex min-h-[56px] flex-1 items-center justify-center rounded-[12px] border border-border px-4 text-base font-black text-secondary-foreground transition-opacity hover:opacity-90"
              >
                + Lançar frete
              </button>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <div>
            <h2 className="text-base font-black tracking-tight text-foreground">{isOpen ? "Frete atual" : "Último frete"}</h2>
            <p className="text-xs text-muted-foreground">
              {isOpen
                ? "Acompanhe o trecho que está rodando agora e o que falta para chegar."
                : "Viagem finalizada: rota e odômetro do fechamento desta viagem."}
            </p>
          </div>
          <TripHeroCard trip={trip} vehicle={isOpen || !vehicle ? vehicle : { ...vehicle, currentKm: 0 }} />
        </section>

        <div id="lancamentos" className="space-y-2">
          <div>
            <h2 className="text-base font-black tracking-tight text-foreground">Lançamentos da viagem</h2>
            <p className="text-xs text-muted-foreground">
              Alterne entre fretes, abastecimentos e despesas para revisar o que já entrou e o que ainda falta lançar.
            </p>
          </div>
          <div className="flex gap-1 border-b border-border">
          {(
            [
              ["freights", "Fretes", iconMapPin],
              ["fuel", "Abastecimentos", iconFuel],
              ["expenses", "Despesas", iconReceipt],
            ] as [Tab, string, IconDefinition][]
          ).map(([key, label, icon]) => (
            <button
              key={key}
              onClick={() => {
                setTab(key);
                setShowForm(false);
              }}
              className={`flex-1 flex min-h-[48px] items-center justify-center gap-1.5 py-2 rounded-t-[12px] text-sm font-bold transition-colors ${
                tab === key
                  ? "bg-card text-foreground shadow-[inset_0_-3px_0_hsl(var(--primary))]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <FontAwesomeIcon icon={icon} className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
          </div>
        </div>

        {tab === "freights" && (
          <FreightTab
            trip={trip}
            vehicle={vehicle}
            isOpen={isOpen}
            showForm={showForm}
            setShowForm={setShowForm}
            addFreight={addFreight}
            updateFreight={updateFreight}
            deleteFreight={deleteFreight}
            startFreight={startFreight}
            completeFreight={completeFreight}
            onRequestOpenFreightForm={() => setShowForm(true)}
            pendingCreations={pendingFreightCreations}
          />
        )}
        {tab === "fuel" && (
          <FuelTab
            trip={trip}
            vehicleFuelings={data.trips
              .filter((t) => t.vehicleId === trip.vehicleId)
              .flatMap((t) => t.fuelings)}
            isOpen={isOpen}
            addFueling={addFueling}
            updateFueling={updateFueling}
            deleteFueling={deleteFueling}
            pendingCreations={pendingFuelingCreations}
          />
        )}
        {tab === "expenses" && (
          <ExpenseTab
            trip={trip}
            isOpen={isOpen}
            showForm={showForm}
            setShowForm={setShowForm}
            addExpense={addExpense}
            updateExpense={updateExpense}
            deleteExpense={deleteExpense}
            pendingChanges={pendingExpenseChanges}
          />
        )}
      </div>
        <section aria-label="Resumo técnico" className="space-y-5 px-4 pt-6">
          <h2 className="text-base font-black tracking-tight text-foreground">
            Resumo técnico
          </h2>

        {isOpen && (
          <section className="space-y-3 border-t border-border pt-4">
            <div className="space-y-1">
              <h3 className="text-sm font-black tracking-tight text-foreground">{smartBanner.title}</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {smartBanner.message}
              </p>
            </div>
            <div className="pt-1">
              <div className="flex flex-wrap gap-2">
                {(["LANÇADO", "ATUAL", "PREVISTO"] as const).map((state) => (
                  <StatusInfoPill key={state} state={state} />
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Toque em um status para ver quando cada leitura aparece.
              </p>
            </div>
          </section>
        )}

        <section className="space-y-2 border-t border-border pt-4">
          <div>
            <h3 className="text-sm font-black tracking-tight text-foreground">
              Viagem até agora
            </h3>
            <p className="text-xs text-muted-foreground">
              Aqui entram só os valores que já estão valendo na viagem, sem misturar o que ainda está planejado.
            </p>
          </div>
          <div className="divide-y divide-border">
            <MetricCard
              label={isOpen ? "Bruto lançado" : "Bruto"}
              state="LANÇADO"
              value={`+ ${formatCurrency(isOpen ? grossToDate : grossTotal)}`}
              valueClass="text-profit"
              icon={<FontAwesomeIcon icon={iconDollarSign} className="w-4 h-4" />}
              helperText={
                isOpen
                  ? "Soma de fretes em andamento e concluídos."
                  : "Valor total dos fretes cadastrados."
              }
              onClick={() =>
                setActiveDetail({
                  title: isOpen ? "Bruto lançado" : "Bruto",
                  value: formatCurrency(isOpen ? grossToDate : grossTotal),
                  description: isOpen
                    ? "Mostra o bruto já lançado em fretes ativos/concluídos, sem incluir fretes apenas planejados."
                    : "Esse é o valor total dos fretes lançados na viagem, antes dos descontos.",
                  lines: isOpen
                    ? [
                        {
                          label: "Bruto lançado",
                          value: formatCurrency(grossToDate),
                        },
                        {
                          label: "Bruto planejado total",
                          value: formatCurrency(grossTotal),
                        },
                      ]
                    : [
                        {
                          label: "Valor bruto total",
                          value: formatCurrency(grossTotal),
                        },
                      ],
                })
              }
            />

            <MetricCard
              label={isOpen ? "Comissão lançada" : "Comissão"}
              state="LANÇADO"
              value={`− ${formatCurrency(
                isOpen ? commissionsToDate : commissionsTotal,
              )}`}
              valueClass="text-expense"
              icon={<FontAwesomeIcon icon={iconWallet} className="w-4 h-4" />}
              helperText={
                isOpen
                  ? "Comissão de fretes em andamento/concluídos."
                  : "Valor da comissão do motorista."
              }
              onClick={() =>
                setActiveDetail({
                  title: isOpen ? "Comissão lançada" : "Comissão",
                  value: formatCurrency(
                    isOpen ? commissionsToDate : commissionsTotal,
                  ),
                  description: isOpen
                    ? "Soma apenas comissão dos fretes já concluídos ou em andamento."
                    : "Esse valor é a soma da comissão dos fretes cadastrados nesta viagem.",
                  lines: isOpen
                    ? [
                        {
                          label: "Comissão lançada",
                          value: formatCurrency(commissionsToDate),
                        },
                        {
                          label: "Comissão planejada total",
                          value: formatCurrency(commissionsTotal),
                        },
                      ]
                    : commissionsByFreight.length > 1
                      ? commissionsByFreight
                      : [
                          {
                            label: "Comissão total",
                            value: formatCurrency(commissionsTotal),
                          },
                        ],
                })
              }
            />

            <MetricCard
              label={isOpen ? "Líquido até agora" : "Líquido"}
              state={isOpen ? "ATUAL" : "LANÇADO"}
              value={`${(isOpen ? netToDate : netTotal) >= 0 ? "+" : "−"} ${formatCurrency(Math.abs(isOpen ? netToDate : netTotal))}`}
              icon={<FontAwesomeIcon icon={iconTrendingUp} className="w-4 h-4" />}
              valueClass={
                (isOpen ? netToDate : netTotal) >= 0
                  ? "text-profit"
                  : "text-expense"
              }
              helperText={
                isOpen
                  ? "Esse valor ainda pode mudar."
                  : "Resultado final da viagem."
              }
              onClick={() =>
                setActiveDetail({
                  title: isOpen ? "Líquido até agora" : "Líquido",
                  value: formatCurrency(isOpen ? netToDate : netTotal),
                  description: isOpen
                    ? "Esse é o valor que sobra até agora. Ele pode mudar até o fim da viagem."
                    : "Esse é o resultado final da viagem.",
                  lines: [
                    {
                      label: "Bruto usado",
                      value: formatCurrency(isOpen ? grossToDate : grossTotal),
                    },
                    {
                      label: "- Comissão usada",
                      value: formatCurrency(
                        isOpen ? commissionsToDate : commissionsTotal,
                      ),
                    },
                    {
                      label: "- Abastecimentos",
                      value: formatCurrency(fuelingCost),
                    },
                    {
                      label: "- Despesas",
                      value: formatCurrency(otherExpenses),
                    },
                    ...(personalExpenses > 0
                      ? [
                          {
                            label: "Gastos pessoais (fora do saldo)",
                            value: formatCurrency(personalExpenses),
                          },
                        ]
                      : []),
                  ],
                })
              }
            />

            <MetricCard
              label="Gastos da viagem"
              state="ATUAL"
              value={`− ${formatCurrency(totalOperationalCosts)}`}
              icon={<FontAwesomeIcon icon={iconReceipt} className="w-4 h-4" />}
              valueClass="text-expense"
              helperText="Soma dos gastos já lançados."
              onClick={() =>
                setActiveDetail({
                  title: "Gastos da viagem",
                  value: formatCurrency(totalOperationalCosts),
                  description:
                    "Aqui entram os gastos já cadastrados na viagem até agora.",
                  lines: [
                    {
                      label: "Abastecimentos",
                      value: formatCurrency(fuelingCost),
                    },
                    { label: "Despesas", value: formatCurrency(otherExpenses) },
                    {
                      label: "Rateios",
                      value: formatCurrency(
                        trip.expenses
                          .filter((e) => e.category === "combustivel_rateio")
                          .reduce((sum, e) => sum + e.value, 0),
                      ),
                    },
                  ],
                })
              }
            />

            <MetricCard
              label={kmLabel}
              state={kmState}
              value={
                currentKmBasis.km > 0 ? `${formatNumber(currentKmBasis.km)} km` : "—"
              }
              icon={<FontAwesomeIcon icon={iconRoute} className="w-4 h-4" />}
              helperText={kmText}
              onClick={() =>
                setActiveDetail({
                  title: kmLabel,
                  value:
                    currentKmBasis.km > 0
                      ? `${formatNumber(currentKmBasis.km)} km`
                      : "—",
                  description: hasRealKm
                    ? isOpen
                      ? "Esse KM foi calculado só com checkpoints e lançamentos reais que já aconteceram na operação."
                      : "Esse KM foi calculado com base no trecho já rodado."
                    : hasEstimatedKm
                      ? isOpen
                        ? "Esse KM usa somente a rota estimada dos fretes em andamento ou concluídos. Fretes planejados ficaram fora dessa conta."
                        : "Esse KM foi calculado pela rota entre origem e destino."
                      : "Ainda não temos KM suficiente para mostrar essa conta.",
                })
              }
            />

            <MetricCard
              label="Média"
              state={avgConsumption > 0 ? "LANÇADO" : "ATUAL"}
              value={
                avgConsumption > 0
                  ? `${formatNumber(avgConsumption)} km/l`
                  : "Aguardando"
              }
              icon={<FontAwesomeIcon icon={iconGauge} className="w-4 h-4" />}
              valueClass={
                avgConsumption > 0 ? "text-profit" : "text-muted-foreground"
              }
              helperText={
                avgConsumption > 0
                  ? "Média dos trechos fechados nesta viagem, ponderada pelos litros de cada trecho."
                  : "A média aparece quando já existe base segura entre tanques cheios."
              }
              onClick={() =>
                setActiveDetail({
                  title: "Média",
                  value:
                    avgConsumption > 0
                      ? `${formatNumber(avgConsumption)} km/l`
                      : "Aguardando",
                  description:
                    avgConsumption > 0
                      ? "Essa média usa os trechos fechados nesta viagem (do tanque cheio anterior até o fechamento, somando os parciais) e pondera pelos litros de cada trecho."
                      : "Média ainda não disponível. Ela aparece quando já existe um tanque cheio anterior válido para comparação.",
                })
              }
            />

            <MetricCard
              label="Km vazio"
              state={emptyKmStatus.emptyKm != null ? "LANÇADO" : "ATUAL"}
              value={
                emptyKmStatus.emptyKm != null
                  ? `${formatNumber(emptyKmStatus.emptyKm)} km`
                  : emptyKmStatus.freightsMissingKm > 0
                    ? "Falta km"
                    : "Aguardando"
              }
              icon={<FontAwesomeIcon icon={iconRoute} className="w-4 h-4" />}
              valueClass={
                emptyKmStatus.emptyKm != null
                  ? "text-foreground"
                  : "text-muted-foreground"
              }
              helperText={
                emptyKmStatus.emptyKm != null
                  ? "Km rodado sem frete nesta viagem."
                  : emptyKmStatus.freightsMissingKm > 0
                    ? `Falta o km de ${emptyKmStatus.freightsMissingKm} ${emptyKmStatus.freightsMissingKm === 1 ? "frete" : "fretes"} pra eu fechar o km vazio. Sem ele, o número sairia pela metade.`
                    : "Aparece quando a viagem tiver km real e frete com km."
              }
              onClick={() =>
                setActiveDetail({
                  title: "Km vazio",
                  value:
                    emptyKmStatus.emptyKm != null
                      ? `${formatNumber(emptyKmStatus.emptyKm)} km`
                      : "Falta km",
                  description:
                    emptyKmStatus.emptyKm != null
                      ? "É o km real rodado menos o km dos fretes. É o trecho que tu rodou sem carga pagando."
                      : "Pra fechar o km vazio eu preciso do km de cada frete. Completa o km inicial e a distância do frete que a conta fecha sozinha.",
                })
              }
            />

            <MetricCard
              label={profitKmLabel}
              state={
                hasRealKm ? "LANÇADO" : hasEstimatedKm ? "PREVISTO" : "ATUAL"
              }
              value={
                (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                  ? `${(isOpen ? profitKmToDate : profitKmTotal) >= 0 ? "+" : "−"} R$ ${formatNumber(Math.abs(isOpen ? profitKmToDate : profitKmTotal))}`
                  : "—"
              }
              icon={<FontAwesomeIcon icon={iconTrendingUp} className="w-4 h-4" />}
              valueClass={
                (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                  ? (isOpen ? profitKmToDate : profitKmTotal) >= 0
                    ? "text-profit"
                    : "text-expense"
                  : "text-muted-foreground"
              }
              helperText={
                hasRealKm
                  ? "Conta feita com o trecho rodado."
                  : hasEstimatedKm
                    ? isOpen
                      ? "Conta feita com a rota dos trechos já em andamento/concluídos."
                      : "Conta feita pela rota cadastrada."
                    : "Aguardando KM da viagem."
              }
              onClick={() =>
                setActiveDetail({
                  title: profitKmLabel,
                  value:
                    (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                      ? `R$ ${formatNumber(isOpen ? profitKmToDate : profitKmTotal)}`
                      : "—",
                  description:
                    (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                      ? `${hasEstimatedKm ? "Esse valor ainda pode mudar durante a viagem. " : ""}${isOpen && kmBasisToDate.source === "estimated" ? "A base de KM considera só trechos operacionais, sem incluir fretes planejados. " : ""}Como o Space Truck chegou nesse valor.`
                      : "Aguardando KM da viagem.",
                  lines:
                    (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                      ? [
                          {
                            label: "Líquido usado",
                            value: formatCurrency(
                              isOpen ? netToDate : netTotal,
                            ),
                          },
                          {
                            label: "KM usado",
                            value: `${formatNumber(isOpen ? kmBasisToDate.km : kmBasisTotal.km)} km`,
                          },
                          {
                            label: "Conta",
                            value: `${formatCurrency(isOpen ? netToDate : netTotal)} ÷ ${formatNumber(isOpen ? kmBasisToDate.km : kmBasisTotal.km)} km`,
                          },
                          ...(isOpen && kmBasisToDate.source === "estimated"
                            ? [
                                {
                                  label: "Base de KM",
                                  value: "Rota dos trechos em andamento/concluídos",
                                },
                              ]
                            : []),
                        ]
                      : undefined,
                })
              }
            />

            <MetricCard
              label={costKmLabel}
              state={
                hasRealKm ? "LANÇADO" : hasEstimatedKm ? "PREVISTO" : "ATUAL"
              }
              value={
                (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                  ? `− R$ ${formatNumber(isOpen ? costKmToDate : costKmTotal)}`
                  : "—"
              }
              icon={<FontAwesomeIcon icon={iconTrendingDown} className="w-4 h-4" />}
              valueClass={
                (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0 ? "text-expense" : "text-muted-foreground"
              }
              helperText={
                hasRealKm
                  ? "Conta feita com o trecho rodado."
                  : hasEstimatedKm
                    ? isOpen
                      ? "Conta feita com a rota dos trechos já em andamento/concluídos."
                      : "Conta feita pela rota cadastrada."
                    : "Aguardando KM da viagem."
              }
              onClick={() =>
                setActiveDetail({
                  title: costKmLabel,
                  value:
                    (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                      ? `R$ ${formatNumber(isOpen ? costKmToDate : costKmTotal)}`
                      : "—",
                  description:
                    (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                      ? `${hasEstimatedKm ? "Esse valor ainda pode mudar durante a viagem. " : ""}${isOpen && kmBasisToDate.source === "estimated" ? "O KM usado aqui vem apenas da rota dos trechos operacionais. " : ""}Aqui entram comissão, abastecimentos e despesas divididos pelo KM usado.`
                      : "Aguardando KM da viagem.",
                  lines:
                    (isOpen ? kmBasisToDate.km : kmBasisTotal.km) > 0
                      ? [
                          {
                            label: "Comissão usada",
                            value: formatCurrency(
                              isOpen ? commissionsToDate : commissionsTotal,
                            ),
                          },
                          {
                            label: "Abastecimentos",
                            value: formatCurrency(fuelingCost),
                          },
                          {
                            label: "Despesas",
                            value: formatCurrency(otherExpenses),
                          },
                          {
                            label: "KM usado",
                            value: `${formatNumber(isOpen ? kmBasisToDate.km : kmBasisTotal.km)} km`,
                          },
                          ...(isOpen && kmBasisToDate.source === "estimated"
                            ? [
                                {
                                  label: "Base de KM",
                                  value: "Rota dos trechos em andamento/concluídos",
                                },
                              ]
                            : []),
                        ]
                      : undefined,
                })
              }
            />
          </div>
        </section>

        <section className="space-y-3 border-t border-border pt-4">
          <div>
            <h3 className="text-sm font-black tracking-tight text-foreground">
              {tripSituation.title}
            </h3>
            <p className="text-xs text-muted-foreground">
              Resumo rápido para entender o momento da viagem sem garimpar os cards.
            </p>
          </div>
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Agora
                </p>
                <h4 className="text-base font-black tracking-tight text-foreground">
                  {tripSituation.headline}
                </h4>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {tripSituation.summary}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTripReadingSheet(true)}
                className="min-h-[48px] shrink-0 rounded-[12px] border border-border px-3 py-2 text-xs font-black text-foreground transition-colors hover:bg-secondary"
              >
                Entender esta leitura
              </button>
            </div>
            <dl className="mt-3 divide-y divide-border border-y border-border">
              {tripSituation.chips.map((chip) => (
                <div
                  key={chip.label}
                  className="flex min-h-[48px] items-center justify-between gap-3 py-2.5"
                >
                  <dt className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                    {chip.label}
                  </dt>
                  <dd className="tabular-nums text-right text-sm font-black text-foreground">
                    {chip.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        </section>

      <MetricDetailDialog
        detail={activeDetail}
        onClose={() => setActiveDetail(null)}
      />
      <TripReadingDrawer
        open={showTripReadingSheet}
        onOpenChange={setShowTripReadingSheet}
        items={tripReadingItems}
      />

      <FinishTripModal
        open={showFinishModal}
        onClose={() => setShowFinishModal(false)}
        minKm={operationMinFinishKm}
        activeFreight={
          activeFreight
            ? {
                origin: activeFreight.origin,
                destination: activeFreight.destination,
              }
            : null
        }
        pendingFreights={trip.freights
          .filter((freight) => freight.status === "planned")
          .map((freight) => ({
            id: freight.id,
            origin: freight.origin,
            destination: freight.destination,
          }))}
        onConfirm={handleFinish}
        isSubmitting={isFinishingTrip}
      />
      <DeleteConfirmDialog
        open={showDeleteTripDialog}
        onOpenChange={(open) => {
          if (!isDeletingTrip) setShowDeleteTripDialog(open);
        }}
        onConfirm={handleDeleteTrip}
        title="Excluir viagem?"
        description="Essa ação remove esta viagem e os lançamentos vinculados a ela."
        isLoading={isDeletingTrip}
      />
    </div>
  );
};

function StatusInfoPill({ state }: { state: InfoState }) {
  const meta = STATUS_META[state];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-[12px] border px-3.5 py-2 text-xs font-black transition-colors ${STATUS_STYLES[state]} hover:opacity-90`}
        >
          <FontAwesomeIcon icon={meta.icon} className="w-3.5 h-3.5" />
          {meta.label}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-w-[260px] rounded-[12px] border-border p-3"
      >
        <div className="flex items-start gap-2">
          <span
            className={`mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border ${STATUS_STYLES[state]}`}
          >
            <FontAwesomeIcon icon={meta.icon} className="w-3.5 h-3.5" />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              {meta.label}
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {meta.hint}
            </p>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function MetricCard({
  label,
  value,
  icon,
  state,
  helperText,
  valueClass = "text-foreground",
  onClick,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  state: InfoState;
  helperText: string;
  valueClass?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[64px] w-full items-start gap-3 px-1 py-3 text-left transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-secondary text-muted-foreground">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-[11px] font-black uppercase tracking-wider text-foreground">
            {label}
          </span>
          <MetricStateDot state={state} />
        </span>
        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
          {helperText}
        </span>
      </span>
      <span className={`tabular-nums shrink-0 text-base font-black tracking-tight ${valueClass}`}>
        {value}
      </span>
    </button>
  );
}

function MetricStateDot({ state }: { state: InfoState }) {
  return (
    <span
      className={`inline-flex h-6 w-6 items-center justify-center rounded-full border ${STATUS_STYLES[state]}`}
      aria-label={`Status ${STATUS_META[state].label}`}
      title={STATUS_META[state].label}
    >
      <FontAwesomeIcon icon={STATUS_META[state].icon} className="w-3.5 h-3.5" />
    </span>
  );
}

function MetricDetailDialog({
  detail,
  onClose,
}: {
  detail: MetricDetail | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!detail} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm rounded-[12px] border-border">
        {detail && (
          <>
            <DialogHeader>
              <DialogTitle>{detail.title}</DialogTitle>
              <DialogDescription className="tabular-nums text-2xl font-black tracking-tight text-foreground pt-1">
                {detail.value}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground leading-relaxed">
                {detail.description}
              </p>
              {detail.lines && detail.lines.length > 0 && (
                <div className="divide-y divide-border border-y border-border">
                  {detail.lines.map((line) => (
                    <div
                      key={line.label}
                      className="flex min-h-[48px] items-center justify-between gap-3 py-2 text-xs"
                    >
                      <span className="text-muted-foreground">
                        {line.label}
                      </span>
                      <span className="tabular-nums font-black">
                        {line.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TripReadingDrawer({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Array<{ label: string; value: string; description: string }>;
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="mx-auto w-full max-w-md rounded-t-[12px]">
        <DrawerHeader className="text-left">
          <DrawerTitle>Como o app está lendo a viagem</DrawerTitle>
          <DrawerDescription>
            Aqui você compara o frete que está rodando agora, o parcial já lançado e a projeção da viagem inteira.
          </DrawerDescription>
        </DrawerHeader>
        <div className="divide-y divide-border px-4 pb-6">
          {items.map((item) => (
            <div
              key={item.label}
              className="py-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {item.label}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
                <span className="tabular-nums shrink-0 text-sm font-black text-foreground">
                  {item.value}
                </span>
              </div>
            </div>
          ))}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export default TripDetailPage;
