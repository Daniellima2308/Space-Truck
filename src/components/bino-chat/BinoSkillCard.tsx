// Cartão de habilidade do Bino (extraído de BinoChat.tsx).
import {
  BINO_CARD_GHOST_BUTTON,
  BINO_CARD_PRIMARY_BUTTON,
  BINO_CARD_UNDO_BUTTON,
} from "./binoCardShared";
import { BinoChatMessage } from "@/lib/binoChat";
import { formatNumber } from "@/lib/calculations";
import {
  FontAwesomeIcon,
  iconAlertTriangle,
  iconCheck,
  iconCircleCheck,
  iconLoader2,
  iconTruck,
  iconX,
} from "@/lib/icons";

/**
 * Cartão de confirmação da habilidade que eu montei a partir da
 * conversa — abrir viagem com o veículo escolhido ou fechar a
 * viagem aberta com o resumo final conferido. Mesmo padrão visual
 * e mesmo ciclo do cartão de lançamento: nada abre nem fecha sem o
 * toque em "Confirmar" (limão), cancelar é discreto, depois de
 * confirmado vira recibo quieto com "Desfazer", e resultado
 * desconhecido não oferece Cancelar. No fechamento, os fretes
 * planejados pendentes aparecem nomeados: confirmar deixa esses
 * trechos fora do consolidado final, sem apagar nada — nunca em
 * silêncio. Serve o chat cheio e a miniatura.
 */
export function BinoSkillCard({
  message,
  undoing = false,
  onConfirm,
  onCancel,
  onUndo,
  onOpenTrip,
}: {
  message: BinoChatMessage;
  /** Desfazer em andamento (o estado "salvo" continua na tela). */
  undoing?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onUndo: () => void;
  /** Vai direto pra viagem aberta (menos toques depois de confirmar). */
  onOpenTrip?: (tripId: string) => void;
}) {
  const skill = message.skillProposal;
  if (!skill) return null;
  const closing = skill.name === "fechar_viagem";
  const status = message.proposalStatus ?? "pendente";
  const faded =
    status === "cancelado" || status === "desfeito" || status === "recusado";
  // Confirmação enviada sem resposta: pode ter aberto/fechado. Sem
  // Cancelar (cancelar afirmaria "não fiz nada"); só tentar de
  // novo, que a idempotência torna seguro.
  const uncertain = status === "erro" && message.proposalUncertain === true;
  const headline = closing ? skill.tripLabel : skill.vehicleLabel;
  const subtitle = closing
    ? status === "salvo"
      ? "Viagem fechada"
      : status === "cancelado"
        ? "Não fechei nada"
        : status === "desfeito"
          ? "Desfiz o fechamento"
          : status === "recusado"
            ? "Não fechei nada"
            : uncertain
              ? "Não sei se fechou"
              : "Confere o resumo antes de eu fechar"
    : status === "salvo"
      ? "Viagem aberta"
      : status === "cancelado"
        ? "Não abri nada"
        : status === "desfeito"
          ? "Desfiz a abertura"
          : status === "recusado"
            ? "Não abri nada"
            : uncertain
              ? "Não sei se abriu"
              : "Confere antes de eu abrir";

  return (
    <div
      data-testid="bino-skill-card"
      role="group"
      aria-label={
        closing
          ? `Fechar viagem ${skill.tripLabel}`
          : `Abrir viagem com ${skill.vehicleLabel}`
      }
      className={`mt-2 w-full min-w-0 rounded-[20px] border border-border bg-card p-4 shadow-sm transition-opacity duration-200 ${faded ? "opacity-60" : ""}`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
        >
          <FontAwesomeIcon icon={iconTruck} className="h-[18px] w-[18px]" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-black leading-tight text-foreground">
          {closing ? "Fechar viagem" : "Abrir viagem"}
          <span className="block truncate text-xs font-semibold text-muted-foreground">
            {subtitle}
          </span>
        </p>
      </div>

      <p
        data-testid="bino-skill-vehicle"
        className="mt-3 break-words text-[22px] font-black leading-tight tracking-tight text-foreground"
      >
        {headline}
      </p>

      {closing && skill.vehicleLabel && (
        <p className="mt-1 text-sm font-semibold text-muted-foreground">
          {skill.vehicleLabel}
        </p>
      )}
      {closing && skill.arrivalKm !== undefined && (
        <p
          data-testid="bino-skill-arrival-km"
          className="mt-1 text-sm font-semibold text-muted-foreground"
        >
          Km de chegada: {formatNumber(skill.arrivalKm)} km
        </p>
      )}
      {closing && skill.activeFreightLabel && (
        <p className="mt-1 text-sm font-semibold text-muted-foreground">
          O frete em andamento ({skill.activeFreightLabel}) conclui junto
          com o fechamento.
        </p>
      )}
      {closing && skill.plannedFreights.length > 0 && (
        <div
          data-testid="bino-skill-planned"
          className="mt-3 rounded-2xl border border-border/70 bg-muted/40 p-3"
        >
          <p className="text-sm font-bold leading-snug text-foreground">
            {skill.plannedFreights.length === 1
              ? "Tem 1 frete planejado pendente:"
              : `Tem ${skill.plannedFreights.length} fretes planejados pendentes:`}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm font-semibold leading-snug text-muted-foreground">
            {skill.plannedFreights.map((planned) => (
              <li key={planned.id}>{planned.label}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm font-semibold leading-snug text-foreground">
            Se confirmar, esses trechos ficam fora do consolidado final da
            viagem. Nada é apagado: eles continuam lançados aqui.
          </p>
        </div>
      )}

      {(status === "erro" || status === "salvo" || status === "recusado") && message.proposalError && (
        <p
          role="alert"
          data-testid="bino-skill-error"
          className="mt-3 flex items-start gap-2 text-sm font-semibold leading-snug text-foreground"
        >
          <FontAwesomeIcon
            icon={iconAlertTriangle}
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <span>{message.proposalError}</span>
        </p>
      )}
      {(status === "pendente" || status === "salvando" || status === "erro") && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            data-testid="bino-skill-confirm"
            aria-label={
              closing
                ? status === "erro"
                  ? `Tentar de novo fechar a viagem ${skill.tripLabel}`
                  : `Confirmar fechamento da viagem ${skill.tripLabel}`
                : status === "erro"
                  ? `Tentar de novo abrir viagem com ${skill.vehicleLabel}`
                  : `Confirmar abertura de viagem com ${skill.vehicleLabel}`
            }
            disabled={status === "salvando"}
            onClick={onConfirm}
            className={BINO_CARD_PRIMARY_BUTTON}
          >
            {status === "salvando" ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                {closing ? "Fechando…" : "Abrindo…"}
              </>
            ) : status === "erro" ? (
              "Tentar de novo"
            ) : (
              <>
                <FontAwesomeIcon icon={iconCheck} className="h-4 w-4" aria-hidden="true" />
                {closing ? "Fechar viagem" : "Confirmar"}
              </>
            )}
          </button>
          {!uncertain && (
            <button
              type="button"
              data-testid="bino-skill-cancel"
              aria-label={
                closing
                  ? "Cancelar fechamento de viagem"
                  : "Cancelar abertura de viagem"
              }
              disabled={status === "salvando"}
              onClick={onCancel}
              className={BINO_CARD_GHOST_BUTTON}
            >
              Cancelar
            </button>
          )}
        </div>
      )}

      {status === "salvo" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
          <p
            role="status"
            className="mr-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-bold text-primary-text"
          >
            <FontAwesomeIcon icon={iconCircleCheck} className="h-4 w-4 shrink-0" aria-hidden="true" />
            {closing ? "Viagem fechada" : "Tá aberta"}
          </p>
          {!closing && onOpenTrip && message.savedRecord && (
            <button
              type="button"
              data-testid="bino-skill-open-trip"
              aria-label="Abrir a viagem que acabei de abrir"
              onClick={() => onOpenTrip(String(message.savedRecord?.id))}
              className="order-3 flex min-h-11 w-full items-center justify-center whitespace-nowrap rounded-full bg-primary px-4 text-sm font-black text-primary-foreground transition-all duration-150 hover:brightness-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Abrir a viagem
            </button>
          )}
          <button
            type="button"
            data-testid="bino-skill-undo"
            aria-label={
              closing
                ? "Desfazer fechamento de viagem"
                : "Desfazer abertura de viagem"
            }
            disabled={undoing || !message.savedRecord}
            onClick={onUndo}
            className={BINO_CARD_UNDO_BUTTON}
          >
            {undoing ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                Desfazendo…
              </>
            ) : (
              "Desfazer"
            )}
          </button>
        </div>
      )}

      {status === "cancelado" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Cancelado
        </p>
      )}
      {status === "desfeito" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          Desfeito
        </p>
      )}
      {status === "recusado" && (
        <p role="status" className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-3 text-sm font-bold text-muted-foreground">
          <FontAwesomeIcon icon={iconX} className="h-3.5 w-3.5" aria-hidden="true" />
          {closing ? "Não fechada" : "Não aberta"}
        </p>
      )}
    </div>
  );
}
