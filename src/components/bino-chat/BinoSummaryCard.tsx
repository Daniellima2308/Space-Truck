// Cartão de resumo da viagem do Bino (extraído de BinoChat.tsx).
import { signedCurrency } from "./binoCardShared";
import { BinoTripSummary } from "@/lib/binoChat";
import {
  formatCurrency,
  formatNumber,
} from "@/lib/calculations";
import {
  FontAwesomeIcon,
  iconWallet,
} from "@/lib/icons";

/**
 * Resumo visual da viagem que eu montei com os dados reais do
 * motorista. Saldo grande e tabular com sinal e cor, linhas com
 * divisória fina (sem caixinha dentro de caixinha) e média/
 * distância só quando eu consegui calcular. Só leitura: nenhum
 * botão, nada é lançado daqui. Serve o chat cheio e a miniatura.
 */
export function BinoSummaryCard({ summary }: { summary: BinoTripSummary }) {
  const rows: Array<{ label: string; value: string; positive?: boolean }> = [
    {
      label: `Fretes (${summary.freightsCount})`,
      value: `+ ${formatCurrency(summary.freightsTotal)}`,
      positive: summary.freightsTotal > 0,
    },
    {
      label: "Comissões",
      value: `− ${formatCurrency(summary.commissionsTotal)}`,
    },
    {
      label: `Despesas (${summary.expensesCount})`,
      value: `− ${formatCurrency(summary.expensesTotal)}`,
    },
    {
      label: `Abastecimentos (${summary.fuelingsCount})`,
      value: `− ${formatCurrency(summary.fuelingsTotal)} · ${formatNumber(summary.litersTotal)} L`,
    },
  ];
  if (summary.averageKmPerLiter !== null) {
    rows.push({
      label: "Média",
      value: `${formatNumber(summary.averageKmPerLiter)} km/L`,
    });
  }
  if (summary.distanceKm !== null) {
    rows.push({
      label:
        summary.distanceSource === "estimada"
          ? "Rota estimada"
          : summary.distanceSource === "rodada"
            ? "Distância rodada"
            : "Distância",
      value: `${summary.distanceSource === "estimada" ? "≈" : ""}${formatNumber(summary.distanceKm)} km`,
    });
  }
  if ((summary.personalExpensesTotal ?? 0) > 0) {
    rows.push({
      label: "Diário de Gastos (fora do saldo)",
      value: `− ${formatCurrency(summary.personalExpensesTotal ?? 0)}`,
    });
  }

  return (
    <div
      data-testid="bino-summary-card"
      role="group"
      aria-label={`Resumo da viagem ${summary.tripLabel}: saldo de ${signedCurrency(summary.balance)}`}
      className="mt-2 w-full min-w-0 rounded-[20px] border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
        >
          <FontAwesomeIcon icon={iconWallet} className="h-[18px] w-[18px]" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-black leading-tight text-foreground">
          Resumo da viagem
          <span className="block truncate text-xs font-semibold text-muted-foreground">
            {summary.tripLabel}
          </span>
        </p>
      </div>

      <p className="mt-3 text-xs font-semibold text-muted-foreground">Saldo</p>
      <p
        data-testid="bino-summary-balance"
        className={`text-[28px] font-black leading-none tabular-nums tracking-tight ${
          summary.balance > 0
            ? "text-profit"
            : summary.balance < 0
              ? "text-expense"
              : "text-foreground"
        }`}
      >
        {signedCurrency(summary.balance)}
      </p>

      <dl className="mt-3">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-baseline justify-between gap-4 border-t border-border/60 py-2 first:border-t-0 first:pt-0"
          >
            <dt className="min-w-0 flex-1 text-xs font-semibold text-muted-foreground">
              {row.label}
            </dt>
            <dd
              className={`shrink-0 whitespace-nowrap text-right text-sm font-bold tabular-nums ${
                row.positive ? "text-profit" : "text-foreground"
              }`}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
