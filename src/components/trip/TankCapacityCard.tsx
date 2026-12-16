import { useEffect, useState } from "react";
import { FontAwesomeIcon, iconChevronDown } from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { TankCapacityEstimate } from "@/lib/tankCapacity";
import { estimateTankLevel, type TankFueling } from "@/lib/tankLevel";

const fmt = (n: number) => n.toLocaleString("pt-BR");

function confidencePill(e: TankCapacityEstimate) {
  if (e.confidence === "alta") return "Já cravei";
  if (e.confidence === "media") return "Quase cravado";
  return "Conhecendo teu tanque";
}

/**
 * Tanque grande em contorno, como régua de medida — vazio por dentro,
 * sem líquido, pra ninguém ler "cheio agora" na passada de olho.
 * O traço lime é a marca da capacidade; as marquinhas são quartos.
 * Animação: o traço desliza uma vez até a marca e para.
 */
function TankRuler({ ratio, animate, floorRatio }: { ratio: number; animate: boolean; floorRatio: number }) {
  const [mark, setMark] = useState(animate ? 0 : ratio);
  const [was, setWas] = useState(animate);
  if (animate !== was) { setWas(animate); setMark(0); }
  useEffect(() => {
    if (!animate) return;
    const f = requestAnimationFrame(() => setMark(ratio));
    return () => cancelAnimationFrame(f);
  }, [animate, ratio]);
  const shown = animate ? mark : ratio;
  const X = 14, Y = 34, W = 292, H = 72;
  const markX = X + Math.max(0.03, Math.min(1, shown)) * W;
  const floorX = X + Math.max(0.03, Math.min(1, floorRatio)) * W;
  return (
    <svg viewBox="0 0 320 128" className="w-full" role="img"
      aria-label="Contorno do tanque como régua, com o traço da capacidade estimada. Não é o nível de agora.">
      {/* boca do tanque */}
      <rect x="238" y="4" width="40" height="14" rx="5" className="fill-foreground/80" />
      <rect x="248" y="16" width="20" height="10" className="fill-foreground/80" />
      {/* corpo: só contorno */}
      <rect x={X} y={Y} width={W} height={H} rx="34"
        className="fill-foreground/[0.03] stroke-foreground/60" strokeWidth="3" />
      {/* faixa de incerteza entre maior enchimento e estimativa */}
      <rect x={floorX} y={Y + 4} width={Math.max(0, X + ratio * W - floorX)} height={H - 8}
        className="fill-lime-500/15" />
      {/* quartos da régua */}
      {[0.25, 0.5, 0.75].map((t) => (
        <g key={t}>
          <line x1={X + t * W} y1={Y + H - 18} x2={X + t * W} y2={Y + H - 6}
            className="stroke-foreground/35" strokeWidth="2.5" strokeLinecap="round" />
          <text x={X + t * W} y={Y + H + 18} textAnchor="middle"
            className="fill-muted-foreground text-[11px] font-semibold">
            {t === 0.5 ? "metade" : t === 0.25 ? "¼" : "¾"}
          </text>
        </g>
      ))}
      <text x={X + 2} y={Y + H + 18} className="fill-muted-foreground text-[11px] font-semibold">vazio</text>
      <text x={X + W - 2} y={Y + H + 18} textAnchor="end" className="fill-muted-foreground text-[11px] font-semibold">cheio</text>
      {/* cintas */}
      {[86, 214].map((x) => (
        <rect key={x} x={x} y={Y - 3} width="10" height={H + 6} rx="4" className="fill-foreground/20" />
      ))}
      {/* traço da capacidade */}
      <g className="transition-transform duration-[900ms] ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(${markX}px)` }}>
        <line x1="0" y1={Y - 10} x2="0" y2={Y + H + 6} className="stroke-lime-500" strokeWidth="4" strokeLinecap="round" />
        <path d={`M -8 ${Y - 20} L 8 ${Y - 20} L 0 ${Y - 9} Z`} className="fill-lime-500" />
      </g>
    </svg>
  );
}

function Stat({ label, value, unit, accent }: { label: string; value: string; unit: string; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 truncate text-[26px] font-extrabold leading-none tabular-nums", accent ? "text-lime-600 dark:text-lime-400" : "text-foreground")}>
        {value}<span className="ml-1 text-sm font-bold text-muted-foreground">{unit}</span>
      </p>
    </div>
  );
}

export function TankCapacityCard({ estimate, fuelings = [] }: {
  estimate: TankCapacityEstimate; fuelings?: TankFueling[];
}) {
  const [open, setOpen] = useState(false);
  const [currentKmInput, setCurrentKmInput] = useState("");
  const [extraKmInput, setExtraKmInput] = useState("");
  const parseKm = (v: string) => { const p = Number(v.replace(/\D/g, "")); return p > 0 ? p : undefined; };
  const level = estimateTankLevel(fuelings, { currentKm: parseKm(currentKmInput), extraKm: parseKm(extraKmInput) });
  const scale = Math.max(estimate.rangeLiters[1], estimate.estimatedLiters * 1.15);
  const ratio = Math.min(1, estimate.estimatedLiters / scale);
  const floorRatio = Math.min(1, estimate.floorLiters / scale);
  const [rangeMin, rangeMax] = estimate.rangeLiters;
  const levelPct = level ? Math.max(0, Math.min(100, Math.round((level.remainingLiters / level.capacity.estimatedLiters) * 100))) : 0;

  return (
    <section className="overflow-hidden rounded-3xl bg-card ring-1 ring-border/60">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="block w-full px-5 pb-4 pt-5 text-left transition-colors active:bg-foreground/[0.03]">
        <span className="flex items-center justify-between gap-3">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Capacidade do tanque</span>
          <span className="flex items-center gap-2">
            <span className="rounded-full bg-lime-500/15 px-2.5 py-1 text-[11px] font-bold text-lime-700 dark:text-lime-300">{confidencePill(estimate)}</span>
            <FontAwesomeIcon icon={iconChevronDown} aria-hidden
              className={cn("h-5 w-5 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")} />
          </span>
        </span>

        <span className="mt-2 block text-base font-semibold text-muted-foreground">
          {estimate.confidence === "baixa" ? "Teu tanque cabe pelo menos " : "Teu tanque é de uns "}
        </span>
        <span className="flex items-baseline gap-2">
          <span className="text-[56px] font-extrabold leading-none tracking-tight tabular-nums text-foreground">
            {fmt(estimate.confidence === "baixa" ? estimate.floorLiters : estimate.estimatedLiters)}
          </span>
          <span className="text-xl font-bold text-muted-foreground">{" litros"}</span>
        </span>

        <span className="mt-1 block"><TankRuler ratio={ratio} floorRatio={floorRatio} animate={open} /></span>

        {level ? (
          <span className="mt-2 grid grid-cols-3 gap-3 border-t border-border/60 pt-4">
            <Stat label="Nível (estimado)" value={`~${fmt(level.remainingLiters)}`} unit="L" accent />
            <Stat label="Dá pra rodar" value={`~${fmt(level.autonomyKm)}`} unit="km" />
            <Stat label="Pra encher" value={`~${fmt(level.litersToFillNow)}`} unit="L" />
          </span>
        ) : (
          <span className="mt-2 block border-t border-border/60 pt-3 text-sm text-muted-foreground">
            {open ? "Toque pra fechar" : "Toque pra ver como eu sei — sem te perguntar nada"}
          </span>
        )}
        {level && (
          <span className="mt-3 block text-sm font-medium text-muted-foreground">
            {open ? "Toque pra fechar" : "Toque pra ver como eu sei e simular o próximo abastecimento"}
          </span>
        )}
      </button>

      <div className={cn("grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
        <div className="overflow-hidden">
          <div className="space-y-5 px-5 pb-5">
            {/* Como eu sei */}
            <div>
              <h3 className="text-sm font-extrabold uppercase tracking-wide text-foreground">Como eu sei</h3>
              <dl className="mt-2 divide-y divide-border/60">
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="text-[15px] text-muted-foreground">Maior enchimento que já vi</dt>
                  <dd className="text-lg font-extrabold tabular-nums">{fmt(estimate.floorLiters)} litros</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="text-[15px] text-muted-foreground">Enchimentos de tanque cheio usados</dt>
                  <dd className="text-lg font-extrabold tabular-nums">{estimate.closingsUsed}</dd>
                </div>
                {rangeMin !== rangeMax && (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="text-[15px] text-muted-foreground">Teu tanque fica entre</dt>
                    <dd className="text-lg font-extrabold tabular-nums">{fmt(rangeMin)}–{fmt(rangeMax)} L</dd>
                  </div>
                )}
              </dl>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
                O traço verde é a medida do tamanho do tanque, não o nível de agora. Não precisei te perguntar nada: aprendi pelo teu histórico.
                {estimate.closingsMissing > 0
                  ? ` Enche até a boca mais ${estimate.closingsMissing} ${estimate.closingsMissing === 1 ? "vez" : "vezes"} que eu cravo o tamanho certinho.`
                  : " Se um dia tu trocar de tanque, eu percebo pelos próximos enchimentos e ajusto sozinho."}
              </p>
            </div>

            {level && (
              <div className="border-t border-border/60 pt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-extrabold uppercase tracking-wide text-foreground">Nível estimado</h3>
                  <p className="text-right text-xs font-semibold text-muted-foreground">
                    {level.referenceIsInformed
                      ? `no km ${fmt(level.referenceKm)}`
                      : `pelo último km lançado (${fmt(level.referenceKm)}${level.lastFuelingDate ? `, em ${level.lastFuelingDate.split("-").reverse().join("/")}` : ""})`}
                  </p>
                </div>

                {/* medidor segmentado: nível, separado da capacidade */}
                <div className="mt-3 flex gap-1" role="img"
                  aria-label={`Nível estimado: ${level.remainingLiters} de ${level.capacity.estimatedLiters} litros`}>
                  {Array.from({ length: 20 }).map((_, i) => (
                    <span key={i} className={cn("h-5 flex-1 rounded-[3px] transition-colors duration-500 motion-reduce:transition-none",
                      i < Math.round(levelPct / 5)
                        ? levelPct <= 20 ? "bg-amber-500" : "bg-lime-500"
                        : "bg-foreground/10")} />
                  ))}
                </div>
                <div className="mt-1.5 flex justify-between text-[11px] font-semibold text-muted-foreground">
                  <span>vazio</span><span className="tabular-nums">{levelPct}% do tanque</span><span>cheio</span>
                </div>

                <p className="mt-3 text-[17px] leading-relaxed">
                  Devem ter uns <strong className="tabular-nums">{fmt(level.remainingLiters)} litros</strong> no tanque.
                  Dá pra rodar uns <strong className="tabular-nums">{fmt(level.autonomyKm)} km</strong>.
                </p>
                <p className="mt-1 text-[17px] leading-relaxed">
                  Pra encher agora, vão uns <strong className="tabular-nums">{fmt(level.litersToFillNow)} litros</strong>
                  {level.litersToFillRange[0] !== level.litersToFillRange[1] &&
                    <span className="text-muted-foreground"> (entre {fmt(level.litersToFillRange[0])} e {fmt(level.litersToFillRange[1])}, pela tua média de {level.average.kmPerLiter.toFixed(1).replace(".", ",")} km/l)</span>}.
                </p>
                {level.future && (
                  <p className={cn("mt-3 rounded-2xl p-3.5 text-[16px] font-semibold leading-relaxed",
                    level.future.runsDry ? "bg-amber-500/15" : "bg-lime-500/10")}>
                    {level.future.runsDry
                      ? `Daqui a ${fmt(level.future.extraKm)} km o tanque não chega pela tua média. Abastece antes.`
                      : `Daqui a ${fmt(level.future.extraKm)} km, pra encher vão uns ${fmt(level.future.litersToFill)} litros (entre ${fmt(level.future.litersToFillRange[0])} e ${fmt(level.future.litersToFillRange[1])}).`}
                  </p>
                )}

                <div className="mt-4 space-y-3">
                  <label className="block">
                    <span className="text-sm font-bold">Km atual <span className="font-semibold text-muted-foreground">(se quiser, nada de obrigação)</span></span>
                    <input inputMode="numeric" placeholder="Ex.: 101.450" value={currentKmInput}
                      onChange={(e) => setCurrentKmInput(e.target.value)}
                      className="input-field mt-1.5 min-h-[52px] w-full text-lg font-bold tabular-nums" />
                  </label>
                  <label className="block">
                    <span className="text-sm font-bold">Vou abastecer daqui a quantos km?</span>
                    <input inputMode="numeric" placeholder="Ex.: 150" value={extraKmInput}
                      onChange={(e) => setExtraKmInput(e.target.value)}
                      className="input-field mt-1.5 min-h-[52px] w-full text-lg font-bold tabular-nums" />
                  </label>
                  <p className="text-sm text-muted-foreground">Sem km novo, eu uso o último lançado.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
