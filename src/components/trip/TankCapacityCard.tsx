import { useEffect, useState } from "react";
import { FontAwesomeIcon, iconChevronDown } from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { TankCapacityEstimate } from "@/lib/tankCapacity";
import { estimateTankLevel, type TankFueling } from "@/lib/tankLevel";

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
  const [animatedMark, setAnimatedMark] = useState(0);
  const [wasAnimating, setWasAnimating] = useState(animate);
  if (animate !== wasAnimating) {
    setWasAnimating(animate);
    setAnimatedMark(0);
  }
  useEffect(() => {
    if (!animate) return;
    const frame = requestAnimationFrame(() => setAnimatedMark(markRatio));
    return () => cancelAnimationFrame(frame);
  }, [animate, markRatio]);
  const mark = animate ? animatedMark : markRatio;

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
  fuelings = [],
}: {
  estimate: TankCapacityEstimate;
  fuelings?: TankFueling[];
}) {
  const [open, setOpen] = useState(false);
  const [currentKmInput, setCurrentKmInput] = useState("");
  const [extraKmInput, setExtraKmInput] = useState("");
  const parseKm = (value: string) => {
    const parsed = Number(value.replace(/\D/g, ""));
    return parsed > 0 ? parsed : undefined;
  };
  const level = estimateTankLevel(fuelings, {
    currentKm: parseKm(currentKmInput),
    extraKm: parseKm(extraKmInput),
  });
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

            {level && (
              <div className="border-t border-border/60 pt-3">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Nível estimado{" "}
                  {level.referenceIsInformed
                    ? `no km ${level.referenceKm.toLocaleString("pt-BR")}`
                    : `pelo último km lançado (${level.referenceKm.toLocaleString("pt-BR")}${level.lastFuelingDate ? `, em ${level.lastFuelingDate.split("-").reverse().join("/")}` : ""})`}
                </p>
                <div
                  className="mt-2 h-4 overflow-hidden rounded-full bg-foreground/10"
                  role="img"
                  aria-label={`Nível estimado: ${level.remainingLiters} de ${level.capacity.estimatedLiters} litros`}
                >
                  <div
                    className="h-full rounded-full bg-lime-500 transition-[width] duration-700 ease-out motion-reduce:transition-none"
                    style={{
                      width: `${Math.round((level.remainingLiters / level.capacity.estimatedLiters) * 100)}%`,
                    }}
                  />
                </div>
                <p className="mt-2">
                  Devem ter uns{" "}
                  <strong className="tabular-nums">{level.remainingLiters} litros</strong>{" "}
                  no tanque. Dá pra rodar uns{" "}
                  <strong className="tabular-nums">{level.autonomyKm} km</strong>.
                </p>
                <p>
                  Pra encher agora, vão uns{" "}
                  <strong className="tabular-nums">{level.litersToFillNow} litros</strong>
                  {level.litersToFillRange[0] !== level.litersToFillRange[1] &&
                    ` (entre ${level.litersToFillRange[0]} e ${level.litersToFillRange[1]}, pela tua média de ${level.average.kmPerLiter.toFixed(1).replace(".", ",")} km/l)`}
                  .
                </p>
                {level.future && (
                  <p>
                    {level.future.runsDry
                      ? `Daqui a ${level.future.extraKm} km o tanque não chega pela tua média. Abastece antes.`
                      : `Daqui a ${level.future.extraKm} km, pra encher vão uns ${level.future.litersToFill} litros (entre ${level.future.litersToFillRange[0]} e ${level.future.litersToFillRange[1]}).`}
                  </p>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="text-sm text-muted-foreground">
                    Km atual (se quiser)
                    <input
                      inputMode="numeric"
                      placeholder="Ex.: 100.900"
                      value={currentKmInput}
                      onChange={(e) => setCurrentKmInput(e.target.value)}
                      className="input-field mt-1 w-full"
                    />
                  </label>
                  <label className="text-sm text-muted-foreground">
                    Abasteço daqui a (km)
                    <input
                      inputMode="numeric"
                      placeholder="Ex.: 150"
                      value={extraKmInput}
                      onChange={(e) => setExtraKmInput(e.target.value)}
                      className="input-field mt-1 w-full"
                    />
                  </label>
                </div>
                <p className="text-sm text-muted-foreground">
                  Sem km novo, eu uso o último lançado. Nada de obrigação.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
