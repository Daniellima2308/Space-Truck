interface PeriodFilterProps {
  value: string;
  onChange: (v: string) => void;
}

const PERIODS = [
  { label: "Hoje", value: "today" },
  { label: "Semana", value: "week" },
  { label: "Mês", value: "month" },
  { label: "Ano", value: "year" },
  { label: "Todos", value: "all" },
];

export function PeriodFilter({ value, onChange }: PeriodFilterProps) {
  return (
    <div role="group" aria-label="Período do resumo" className="no-scrollbar flex gap-1.5 overflow-x-auto">
      {PERIODS.map((p) => (
        <button
          key={p.value}
          type="button"
          onClick={() => onChange(p.value)}
          aria-pressed={value === p.value}
          className={`h-12 shrink-0 whitespace-nowrap rounded-full border px-4 text-sm font-bold transition-colors ${
            value === p.value
              ? "border-foreground bg-foreground text-background"
              : "border-border bg-card text-muted-foreground hover:text-foreground"
          }`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
