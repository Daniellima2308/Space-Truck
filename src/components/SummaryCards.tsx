import { formatCurrency } from "@/lib/calculations";
import { FontAwesomeIcon, iconDollarSign, iconTrendingDown, iconTrendingUp, iconPercent } from "@/lib/icons";

interface SummaryCardsProps {
  grossRevenue: number;
  netRevenue: number;
  totalExpenses: number;
  totalCommissions: number;
}

/** Dinheiro com cor + sinal, número tabular. Zero não ganha sinal. */
function signed(value: number, sign: "+" | "−"): string {
  if (value === 0) return formatCurrency(0);
  return `${sign} ${formatCurrency(Math.abs(value))}`;
}

export function SummaryCards({ grossRevenue, netRevenue, totalExpenses, totalCommissions }: SummaryCardsProps) {
  const rows = [
    { label: "Faturamento Bruto", icon: iconDollarSign, value: signed(grossRevenue, "+"), valueClass: "text-foreground" },
    { label: "Total Despesas", icon: iconTrendingDown, value: signed(totalExpenses, "−"), valueClass: "text-expense" },
    { label: "Total Comissões", icon: iconPercent, value: signed(totalCommissions, "−"), valueClass: "text-warning" },
  ];

  return (
    <div className="rounded-[12px] border border-border bg-card px-4 py-4">
      {/* O número da decisão primeiro: líquido do período, grande. */}
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <FontAwesomeIcon icon={iconTrendingUp} className="h-3.5 w-3.5" />
        Valor Líquido
      </p>
      <p
        className={`tabular-nums mt-1 text-[34px] font-black leading-none tracking-tight ${
          netRevenue > 0 ? "text-profit" : netRevenue < 0 ? "text-expense" : "text-foreground"
        }`}
      >
        {signed(netRevenue, netRevenue < 0 ? "−" : "+")}
      </p>

      <dl className="mt-4 divide-y divide-border border-t border-border">
        {rows.map((row) => (
          <div key={row.label} className="flex min-h-12 items-center justify-between gap-3 py-2.5">
            <dt className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <FontAwesomeIcon icon={row.icon} className="h-3.5 w-3.5" />
              {row.label}
            </dt>
            <dd className={`tabular-nums text-base font-bold ${row.valueClass}`}>{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
