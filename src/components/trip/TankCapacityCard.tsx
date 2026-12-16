import { useEffect, useId, useRef, useState } from "react";
import {
  FontAwesomeIcon,
  iconAlertTriangle,
  iconChevronDown,
  iconPencil,
} from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { TankCapacityEstimate } from "@/lib/tankCapacity";
import {
  estimateTankLevel,
  type TankFueling,
  type TankLevelEstimate,
} from "@/lib/tankLevel";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const fmtAverage = (n: number) => n.toFixed(1).replace(".", ",");

function fmtDate(iso?: string): string | null {
  if (!iso) return null;
  const [year, month, day] = iso.split("-");
  if (!year || !month || !day) return null;
  return `${day}/${month}/${year}`;
}

/**
 * Capacidade é coadjuvante: rodapé curto nos dois estados, dizendo de
 * quantos enchimentos cheios a estimativa saiu. A ressalva muda com a
 * confiança pra nunca cravar tamanho que o histórico ainda não sustenta.
 */
function capacityFooter(estimate: TankCapacityEstimate): string {
  const closings = `${estimate.closingsUsed} ${
    estimate.closingsUsed === 1
      ? "abastecimento cheio"
      : "abastecimentos cheios"
  }`;
  if (estimate.confidence === "alta")
    return `Tanque estimado em ${fmt(estimate.estimatedLiters)} litros (${closings})`;
  if (estimate.confidence === "media")
    return `Tanque estimado em uns ${fmt(estimate.estimatedLiters)} litros (${closings})`;
  return `Tanque estimado em pelo menos ${fmt(estimate.floorLiters)} litros (${closings})`;
}

/**
 * Base da conta em palavra simples, visível já no card fechado:
 * de qual km a conta partiu, quando ele foi lançado e qual média
 * foi usada. Sem isso o número grande vira chute na cabeça de quem lê.
 */
function baseLine(level: TankLevelEstimate): string {
  const average = `tua média de ${fmtAverage(level.average.kmPerLiter)} km por litro`;
  if (level.referenceIsInformed)
    return `Conta pelo km ${fmt(level.referenceKm)} que tu informou, com ${average}.`;
  const date = fmtDate(level.lastFuelingDate);
  return `Conta pelo último km lançado: ${fmt(level.referenceKm)}${date ? `, em ${date}` : ""}. Usei ${average}.`;
}

/**
 * Idade do último lançamento em dias corridos. Passou de 3 dias, a
 * linha da conta fica âmbar: a estimativa pode estar velha e o
 * motorista precisa saber disso de passada de olho, não só pela data.
 */
function lastFuelingAgeDays(
  level: TankLevelEstimate,
  now: Date,
): number | null {
  if (level.referenceIsInformed || !level.lastFuelingDate) return null;
  const [year, month, day] = level.lastFuelingDate.split("-").map(Number);
  if (!year || !month || !day) return null;
  const launched = Date.UTC(year, month - 1, day);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today - launched) / 86_400_000);
}

/**
 * Tanque desenhado de verdade (referência premium do Daniel), mas o
 * líquido fica SEMPRE na altura do nível estimado real — nunca cheio
 * de verde quando não está. Embaixo só o % centralizado: vazio/cheio
 * nas pontas liam como eixo horizontal e brigavam com o desenho.
 * Altura e brilho contidos pra não competir com a autonomia (418 km).
 */
function TankVisual({ pct, low }: { pct: number | null; low: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const clipId = `tank-clip-${uid}`;
  const liquidId = `tank-liquid-${uid}`;
  const shellId = `tank-shell-${uid}`;
  // Interior do tanque: x 36..304, y 34..98 (altura 64, discreto).
  const known = pct !== null;
  const levelY = known ? 98 - (pct / 100) * 64 : 98;
  const liquidTop = low ? "#fbbf24" : "#a3e635";
  const liquidBottom = low ? "#b45309" : "#4d7c0f";
  return (
    <span className="relative block">
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-14 top-5 h-14 rounded-full blur-xl",
          low ? "bg-amber-500/10" : "bg-lime-500/10 dark:bg-lime-400/[0.07]",
        )}
      />
      <svg
        viewBox="0 0 340 124"
        className="relative block w-full"
        role="img"
        aria-label={known ? `Nível estimado: ${pct}% do tanque` : "Nível do tanque desconhecido"}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x="36" y="34" width="268" height="64" rx="32" />
          </clipPath>
          <linearGradient id={liquidId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={liquidTop} />
            <stop offset="45%" stopColor={low ? "#f59e0b" : "#84cc16"} />
            <stop offset="100%" stopColor={liquidBottom} />
          </linearGradient>
          <linearGradient id={shellId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--foreground))" stopOpacity="0.16" />
            <stop offset="35%" stopColor="hsl(var(--foreground))" stopOpacity="0.04" />
            <stop offset="100%" stopColor="hsl(var(--foreground))" stopOpacity="0.12" />
          </linearGradient>
        </defs>

        {/* sombra no chão */}
        <ellipse cx="170" cy="114" rx="118" ry="6" fill="hsl(var(--foreground))" opacity="0.14" />

        {/* cintas só embaixo do corpo, como suporte,
            sem cortar o líquido */}
        {[96, 228].map((x) => (
          <g key={x}>
            <rect x={x} y="94" width="14" height="20" rx="3" fill="#454c55" />
            <rect x={x + 2} y="94" width="3" height="20" fill="#ffffff" opacity="0.14" />
          </g>
        ))}

        {/* corpo vazio (vidro/metal) */}
        <rect x="36" y="34" width="268" height="64" rx="32" fill={`url(#${shellId})`} />

        {/* líquido na altura real do nível, com onda suave */}
        <g clipPath={`url(#${clipId})`}>
          <g
            style={{ transform: `translateY(${levelY}px)` }}
            className="transition-transform duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          >
            <path
              className="tank-wave"
              d="M-120 4 Q -90 -4 -60 4 T 0 4 T 60 4 T 120 4 T 180 4 T 240 4 T 300 4 T 360 4 T 420 4 L 420 96 L -120 96 Z"
              fill={`url(#${liquidId})`}
            />
            <path
              className="tank-wave-slow"
              d="M-120 4 Q -90 -4 -60 4 T 0 4 T 60 4 T 120 4 T 180 4 T 240 4 T 300 4 T 360 4 T 420 4"
              fill="none"
              stroke="#ecfccb"
              strokeOpacity="0.5"
              strokeWidth="2"
            />
          </g>
          {/* brilho de vidro */}
          <rect x="56" y="39" width="228" height="10" rx="5" fill="#ffffff" opacity="0.08" />
          {/* marcas de quarto */}
          {[103, 170, 237].map((x) => (
            <line
              key={x}
              x1={x}
              y1="38"
              x2={x}
              y2="94"
              stroke="hsl(var(--foreground))"
              strokeOpacity="0.18"
              strokeDasharray="3 5"
            />
          ))}
        </g>

        {/* casca, aros das pontas e contorno */}
        <rect
          x="36"
          y="34"
          width="268"
          height="64"
          rx="32"
          fill="none"
          stroke="hsl(var(--foreground))"
          strokeOpacity="0.45"
          strokeWidth="2"
        />
        <path d="M58 36 V96" stroke="hsl(var(--foreground))" strokeOpacity="0.3" strokeWidth="2" />
        <path d="M282 36 V96" stroke="hsl(var(--foreground))" strokeOpacity="0.3" strokeWidth="2" />

        {/* bocal com tampa */}
        <g>
          <rect x="216" y="20" width="34" height="16" rx="4" fill="#59616b" />
          <rect x="212" y="13" width="42" height="10" rx="5" fill="#454c55" />
          <rect x="216" y="15" width="34" height="3" rx="1.5" fill="#ffffff" opacity="0.25" />
        </g>
      </svg>
      <span className="mt-1 block text-center text-base font-extrabold tabular-nums text-foreground">
        {known ? `${pct}% do tanque` : "Nível desconhecido"}
      </span>
    </span>
  );
}

function HeroStat({
  label,
  value,
  unit,
  note,
}: {
  label: string;
  value: string;
  unit: string;
  note?: string;
}) {
  return (
    <span className="block min-w-0">
      <span className="block whitespace-nowrap text-[12px] font-extrabold uppercase tracking-[0.04em] text-foreground/85 dark:text-foreground">
        {label}
      </span>
      <span className="mt-1 block text-[30px] font-extrabold leading-none tabular-nums text-foreground">
        {value}
        <span className="ml-1.5 text-base font-bold text-muted-foreground dark:text-foreground/85">
          {unit}
        </span>
      </span>
      {note && (
        <span className="mt-1 block text-sm font-semibold text-foreground/85 dark:text-foreground">
          {note}
        </span>
      )}
    </span>
  );
}

export function TankCapacityCard({
  estimate,
  fuelings = [],
  now = new Date(),
}: {
  estimate: TankCapacityEstimate;
  fuelings?: TankFueling[];
  /** Relógio injetável pra idade do lançamento ser testável. */
  now?: Date;
}) {
  const [open, setOpen] = useState(false);
  const [currentKmInput, setCurrentKmInput] = useState("");
  const [extraKmInput, setExtraKmInput] = useState("");
  // Abastecimento novo muda a base da conta: km informado antigo sai,
  // senão o card fechado diverge do simulador ao voltar pra aba.
  const fuelingsSignature = fuelings.map((f) => `${f.kmCurrent}:${f.date ?? ""}`).join("|");
  const lastSignature = useRef(fuelingsSignature);
  useEffect(() => {
    if (lastSignature.current !== fuelingsSignature) {
      lastSignature.current = fuelingsSignature;
      setCurrentKmInput("");
      setExtraKmInput("");
    }
  }, [fuelingsSignature]);
  // Fechar o card encerra a simulação: os dois campos voltam vazios,
  // senão o resíduo reaparece divergindo do card fechado ao reabrir.
  const closeCard = () => {
    setOpen(false);
    setCurrentKmInput("");
    setExtraKmInput("");
  };
  const parseKm = (value: string) => {
    const parsed = Number(value.replace(/\D/g, ""));
    return parsed > 0 ? parsed : undefined;
  };
  const level = estimateTankLevel(fuelings, {
    currentKm: parseKm(currentKmInput),
    extraKm: parseKm(extraKmInput),
  });
  const [rangeMin, rangeMax] = estimate.rangeLiters;
  const levelPct = level
    ? Math.max(
        0,
        Math.min(
          100,
          Math.round(
            (level.remainingLiters / level.capacity.estimatedLiters) * 100,
          ),
        ),
      )
    : 0;
  const lowFuel = level != null && levelPct <= 20;
  const launchAgeDays = level ? lastFuelingAgeDays(level, now) : null;
  const staleLaunch = launchAgeDays != null && launchAgeDays > 3;

  return (
    <section className="overflow-hidden rounded-[28px] bg-gradient-to-b from-card to-secondary/40 shadow-[0_18px_40px_-18px_hsl(var(--foreground)/0.35)] ring-1 ring-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => (open ? closeCard() : setOpen(true))}
        className="block min-h-12 w-full px-5 pb-5 pt-5 text-left transition-colors motion-reduce:transition-none active:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-lime-500/15 px-3 py-1.5 text-[13px] font-extrabold uppercase tracking-[0.14em] text-foreground">
            <span aria-hidden className="h-2 w-2 rounded-full bg-lime-500 dark:bg-lime-400" />
            Diesel estimado agora
          </span>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary">
            <FontAwesomeIcon
              icon={iconChevronDown}
              aria-hidden
              className={cn(
                "h-5 w-5 text-foreground transition-transform duration-300 motion-reduce:transition-none",
                open && "rotate-180",
              )}
            />
          </span>
        </span>

        {level ? (
          <>
            {/* Herói: autonomia. É a pergunta que o caminhoneiro faz. */}
            <span className="mt-1 block text-lg font-bold text-foreground">
              Dá pra rodar
            </span>
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[64px] font-extrabold leading-none tracking-tight tabular-nums text-foreground">
                {fmt(level.autonomyKm)}
              </span>
              <span className="text-2xl font-extrabold text-muted-foreground dark:text-foreground/85">
                km
              </span>
            </span>
            {level.autonomyRangeKm[0] !== level.autonomyRangeKm[1] && (
              <span className="mt-1 block text-[15px] font-extrabold tabular-nums text-foreground/90 dark:text-foreground">
                entre {fmt(level.autonomyRangeKm[0])} e{" "}
                {fmt(level.autonomyRangeKm[1])} km, pela tua média
              </span>
            )}
            {level.heavyAutonomyKm < level.autonomyKm && (
              <span className="mt-1 block text-[15px] font-semibold tabular-nums text-foreground/85 dark:text-foreground">
                Na serra ou com carga pesada, conta com{" "}
                {fmt(level.heavyAutonomyKm)} km.
              </span>
            )}

            {lowFuel && (
              <span className="mt-3 flex items-center gap-2 rounded-2xl bg-amber-500/20 px-3.5 py-3 text-base font-extrabold text-amber-800 dark:text-amber-200">
                <FontAwesomeIcon
                  icon={iconAlertTriangle}
                  aria-hidden
                  className="h-5 w-5 shrink-0"
                />
                Pouco diesel. Abastece logo que der.
              </span>
            )}

            <span className="mt-4 block">
              <TankVisual pct={levelPct} low={lowFuel} />
            </span>

            <span className="mt-4 grid grid-cols-2 gap-4">
              <HeroStat
                label="Estimado no tanque"
                value={fmt(level.remainingLiters)}
                unit="litros"
              />
              <HeroStat
                label="Pra encher"
                value={fmt(level.litersToFillNow)}
                unit="litros"
                note={level.litersToFillNow === 0 ? "Tá cheio" : undefined}
              />
            </span>

            <span
              className={cn(
                "mt-4 block text-[15px] leading-relaxed",
                staleLaunch
                  ? "font-bold text-amber-700 dark:text-amber-300"
                  : "font-medium text-foreground/85 dark:text-foreground",
              )}
            >
              {baseLine(level)}
              {staleLaunch &&
                ` Faz ${launchAgeDays} dias, a conta pode estar velha.`}
            </span>
          </>
        ) : (
          <>
            <span className="mt-2 block text-[28px] font-extrabold leading-tight text-foreground">
              Ainda não sei quanto tem no tanque
            </span>
            <span className="mt-3 block opacity-70">
              <TankVisual pct={null} low={false} />
            </span>
            <span className="mt-2 block text-base font-medium leading-relaxed text-foreground/85 dark:text-foreground">
              Enche até a boca e lança o km. Na segunda vez que tu encher
              assim, eu já faço a conta sozinho: quanto tem, quantos km dá
              pra rodar e quantos litros vão pra encher.
            </span>
          </>
        )}

        {!open && (
          <span className="mt-4 block border-t border-border pt-3.5 text-sm font-semibold leading-relaxed text-foreground/85 dark:text-foreground">
            {capacityFooter(estimate)}
          </span>
        )}
        {!open && (
          <span className="mt-3 block text-base font-extrabold text-primary-text">
            {level
              ? "Toque pra simular o próximo abastecimento"
              : "Toque pra ver o que eu já sei"}
          </span>
        )}
      </button>

      <div
        aria-hidden={!open}
        className={cn(
          "grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-out motion-reduce:transition-none",
          open
            ? "visible grid-rows-[1fr] opacity-100"
            : "invisible grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden">
          <div className="space-y-6 px-5 pb-5">
            {level && (
              <div className="border-t border-border pt-5">
                <h3 className="text-lg font-extrabold text-foreground">
                  Simula o próximo abastecimento
                </h3>


                <div className="mt-4 grid grid-cols-[1.35fr_1fr] items-end gap-3">
                  <label className="block min-w-0">
                    <span className="text-[15px] font-bold text-foreground">
                      Km atual{" "}
                      <span className="font-semibold text-muted-foreground dark:text-foreground/85">
                        (se quiser)
                      </span>
                    </span>
                    <span className="relative mt-1.5 block">
                      <input
                        inputMode="numeric"
                        placeholder={`Ex.: ${fmt(level.referenceKm)}`}
                        value={currentKmInput}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "");
                          setCurrentKmInput(digits ? fmt(Number(digits)) : "");
                        }}
                        className="input-field min-h-[52px] w-full border-2 border-foreground/30 bg-background pr-11 text-lg font-bold tabular-nums placeholder:text-foreground/70 dark:placeholder:text-foreground/85 focus:border-primary"
                      />
                      <FontAwesomeIcon
                        icon={iconPencil}
                        aria-hidden
                        className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/75 dark:text-foreground"
                      />
                    </span>
                  </label>
                  <label className="block min-w-0">
                    <span className="text-[15px] font-bold text-foreground">
                      Vou abastecer daqui a
                    </span>
                    <span className="relative mt-1.5 block">
                      <input
                        inputMode="numeric"
                        placeholder="150"
                        value={extraKmInput}
                        onChange={(e) => setExtraKmInput(e.target.value)}
                        className="input-field min-h-[52px] w-full border-2 border-foreground/30 bg-background pr-11 text-lg font-bold tabular-nums placeholder:text-foreground/70 dark:placeholder:text-foreground/85 focus:border-primary"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-base font-bold text-muted-foreground dark:text-foreground/85">
                        km
                      </span>
                    </span>
                  </label>
                </div>

                <div className="mt-3 flex gap-2">
                  {[150, 300, 500].map((km) => {
                    const active = parseKm(extraKmInput) === km;
                    return (
                      <button
                        key={km}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setExtraKmInput(active ? "" : String(km))
                        }
                        className={cn(
                          "min-h-12 flex-1 rounded-full text-base font-extrabold tabular-nums transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "bg-primary text-primary-foreground ring-2 ring-primary ring-offset-2 ring-offset-card"
                            : "bg-secondary text-foreground ring-1 ring-border",
                        )}
                      >
                        {km} km
                      </button>
                    );
                  })}
                </div>

                {level.future &&
                  (level.future.runsDry ? (
                    <p className="mt-4 flex items-start gap-2 rounded-2xl bg-amber-500/20 px-3.5 py-3 text-base font-bold leading-relaxed text-amber-800 dark:text-amber-200">
                      <FontAwesomeIcon
                        icon={iconAlertTriangle}
                        aria-hidden
                        className="mt-0.5 h-5 w-5 shrink-0"
                      />
                      <span>
                        Daqui a {fmt(level.future.extraKm)} km o tanque não
                        chega. Pela tua média, o diesel acaba em uns{" "}
                        {fmt(level.autonomyKm)} km. Abastece antes.
                      </span>
                    </p>
                  ) : (
                    <p className="mt-4 rounded-2xl bg-lime-500/15 px-3.5 py-3 text-base font-bold leading-relaxed text-foreground">
                      Daqui a {fmt(level.future.extraKm)} km, pra encher vão
                      uns{" "}
                      <strong className="tabular-nums">
                        {fmt(level.future.litersToFill)} litros
                      </strong>
                      {level.future.litersToFillRange[0] !==
                        level.future.litersToFillRange[1] && (
                        <span className="font-semibold text-muted-foreground dark:text-foreground/85">
                          {" "}
                          (entre {fmt(level.future.litersToFillRange[0])} e{" "}
                          {fmt(level.future.litersToFillRange[1])})
                        </span>
                      )}
                      .
                    </p>
                  ))}

              </div>
            )}

            <div className="border-t border-border pt-5">
              <h3 className="text-lg font-extrabold text-foreground">
                Como eu fiz a conta
              </h3>
              <dl className="mt-2 divide-y divide-border">
                {level && (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="text-[15px] font-semibold text-foreground/85 dark:text-foreground">
                      Tua média
                    </dt>
                    <dd className="text-lg font-extrabold tabular-nums text-foreground">
                      {fmtAverage(level.average.kmPerLiter)} km por litro
                    </dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="text-[15px] font-semibold text-foreground/85 dark:text-foreground">
                    Maior enchimento que já vi
                  </dt>
                  <dd className="text-lg font-extrabold tabular-nums text-foreground">
                    {fmt(estimate.floorLiters)} litros
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="text-[15px] font-semibold text-foreground/85 dark:text-foreground">
                    Enchimentos de tanque cheio usados
                  </dt>
                  <dd className="text-lg font-extrabold tabular-nums text-foreground">
                    {estimate.closingsUsed}
                  </dd>
                </div>
                {rangeMin !== rangeMax && (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="text-[15px] font-semibold text-foreground/85 dark:text-foreground">
                      Teu tanque fica entre
                    </dt>
                    <dd className="text-lg font-extrabold tabular-nums text-foreground">
                      {fmt(rangeMin)} e {fmt(rangeMax)} litros
                    </dd>
                  </div>
                )}
              </dl>
              {estimate.closingsMissing > 0 && (
                <p className="mt-2 text-[15px] font-medium leading-relaxed text-foreground/85 dark:text-foreground">
                  Enche até a boca mais {estimate.closingsMissing}{" "}
                  {estimate.closingsMissing === 1 ? "vez" : "vezes"} que eu
                  cravo o tamanho certinho.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Expandido: capacidade discreta por último. Fechado ela entra
          dentro do botão, antes do gatilho, que é a última linha. */}
      {open && (
        <div className="px-5 pb-5">
          <p className="border-t border-border pt-3.5 text-sm font-semibold leading-relaxed text-foreground/85 dark:text-foreground">
            {capacityFooter(estimate)}
          </p>
          <button
            type="button"
            onClick={closeCard}
            className="mt-3 flex min-h-12 w-full items-center justify-center rounded-full bg-secondary text-base font-extrabold text-foreground ring-1 ring-border transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Toque pra fechar
          </button>
        </div>
      )}
    </section>
  );
}
