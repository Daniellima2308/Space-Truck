import { useEffect, useState } from "react";
import { FontAwesomeIcon, iconChevronDown } from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { TankCapacityEstimate } from "@/lib/tankCapacity";

function headline(estimate: TankCapacityEstimate): string {
  if (estimate.confidence === "alta")
    return `Teu tanque é de uns ${estimate.estimatedLiters} litros`;
  if (estimate.confidence === "media")
    return `Teu tanque deve ser de uns ${estimate.estimatedLiters} litros`;
  return `Teu tanque cabe pelo menos ${estimate.floorLiters} litros`;
}

function confidenceLine(estimate: TankCapacityEstimate): string {
  if (estimate.confidence === "alta") return "Já cravei pelo teu histórico";
  if (estimate.confidence === "media") return "Tô chegando lá";
  return "Ainda tô conhecendo teu tanque";
}

/**
 * Régua de capacidade, não nível: o tanque é só contorno vazio e o traço
 * verde é a marca da medida estimada. Nada de líquido enchendo, pra
 * ninguém ler "tanque cheio agora" numa passada de olho. A animação é o
 * traço deslizando até a estimativa, uma vez, e para.
 */
function TankDrawing({
  markRatio,
  animate,
}: {
  markRatio: number;
  animate: boolean;
}) {
  const [mark, setMark] = useState(animate ? 0 : markRatio);
  useEffect(() => {
    if (!animate) {
      setMark(markRatio);
      return;
    }
    const frame = requestAnimationFrame(() => setMark(markRatio));
    return () => cancelAnimationFrame(frame);
  }, [animate, markRatio]);

  const tankX = 6;
  const tankY = 20;
  const tankW = 132;
  const tankH = 42;
  const markX = tankX + Math.max(0.04, Math.min(1, mark)) * tankW;

  return (
    <svg
      viewBox="0 0 144 74"
      className="h-[4.5rem] w-36 shrink-0"
      role="img"
      aria-label="Contorno do tanque como régua, com o traço da capacidade estimada"
    >
      {/* tampa */}
      <rect x="100" y="2" width="26" height="12" rx="4" className="fill-foreground/80" />
      <rect x="106" y="12" width="14" height="8" className="fill-foreground/80" />
      {/* corpo do tanque: só contorno, vazio por dentro */}
      <rect
        x={tankX}
        y={tankY}
        width={tankW}
        height={tankH}
        rx="20"
        className="fill-foreground/[0.04] stroke-foreground/70"
        strokeWidth="2.5"
      />
      {/* marquinhas da régua, de quarto em quarto */}
      {[0.25, 0.5, 0.75].map((tick) => (
        <line
          key={tick}
          x1={tankX + tick * tankW}
          y1={tankY + tankH - 12}
          x2={tankX + tick * tankW}
          y2={tankY + tankH - 4}
          className="stroke-foreground/40"
          strokeWidth="2"
        />
      ))}
      {/* cintas que seguram o tanque */}
      {[34, 96].map((x) => (
        <rect
          key={x}
          x={x}
          y={tankY - 2}
          width="7"
          height={tankH + 4}
          rx="3"
          className="fill-foreground/25"
        />
      ))}
      {/* traço da medida estimada, desliza uma vez e para */}
      <g className="transition-transform duration-700 ease-out motion-reduce:transition-none" style={{ transform: `translateX(${markX}px)` }}>
        <line x1="0" y1={tankY - 6} x2="0" y2={tankY + tankH + 4} className="stroke-lime-500" strokeWidth="3.5" strokeLinecap="round" />
        <path d={`M -6 ${tankY - 12} L 6 ${tankY - 12} L 0 ${tankY - 4} Z`} className="fill-lime-500" />
      </g>
    </svg>
  );
}

export function TankCapacityCard({
  estimate,
}: {
  estimate: TankCapacityEstimate;
}) {
  const [open, setOpen] = useState(false);
  // A régua vai um pouco além da estimativa, pro traço não colar na ponta.
  const scale = Math.max(
    estimate.rangeLiters[1],
    estimate.estimatedLiters * 1.2,
  );
  const fillRatio = Math.min(1, estimate.estimatedLiters / scale);
  const [rangeMin, rangeMax] = estimate.rangeLiters;

  return (
    <section className="rounded-2xl bg-card ring-1 ring-border/60">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-20 w-full items-center gap-3 px-4 py-3 text-left"
      >
        <TankDrawing markRatio={fillRatio} animate={open} />
        <span className="min-w-0 flex-1">
          <span className="block whitespace-nowrap text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Capacidade do tanque
          </span>
          <span className="block text-lg font-bold leading-snug text-foreground">
            {headline(estimate)}
          </span>
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {confidenceLine(estimate)}.{" "}
            {open ? "Toque pra fechar" : "Toque pra ver como eu sei"}
          </span>
        </span>
        <FontAwesomeIcon
          icon={iconChevronDown}
          aria-hidden
          className={cn(
            "h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>

      <div
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden">
          <div className="space-y-2 px-4 pb-4 text-base text-foreground">
            <p>
              Maior enchimento que já vi:{" "}
              <strong className="tabular-nums">{estimate.floorLiters} litros</strong>.
              O traço verde no desenho marca essa medida. Não é o nível de agora, é o tamanho do tanque.
            </p>
            <p>
              Usei{" "}
              <strong className="tabular-nums">
                {estimate.closingsUsed}{" "}
                {estimate.closingsUsed === 1 ? "enchimento" : "enchimentos"} de
                tanque cheio
              </strong>{" "}
              teus pra chegar nisso. Não precisei te perguntar nada.
            </p>
            {rangeMin !== rangeMax && (
              <p>
                Por enquanto, teu tanque fica entre{" "}
                <strong className="tabular-nums">
                  {rangeMin} e {rangeMax} litros
                </strong>
                .
              </p>
            )}
            {estimate.closingsMissing > 0 ? (
              <p>
                Enche até a boca mais{" "}
                <strong className="tabular-nums">
                  {estimate.closingsMissing}{" "}
                  {estimate.closingsMissing === 1 ? "vez" : "vezes"}
                </strong>{" "}
                que eu cravo o tamanho certinho.
              </p>
            ) : (
              <p>
                Se um dia tu trocar de tanque, eu percebo pelos próximos
                enchimentos e ajusto sozinho.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
