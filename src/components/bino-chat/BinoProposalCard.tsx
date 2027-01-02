// Cartão de lançamento do Bino (extraído de BinoChat.tsx).
import {
  BINO_CARD_GHOST_BUTTON,
  BINO_CARD_PRIMARY_BUTTON,
  BINO_CARD_UNDO_BUTTON,
  BINO_PROPOSAL_COPY,
  proposalDetails,
} from "./binoCardShared";
import { BinoChatMessage } from "@/lib/binoChat";
import { formatCurrency } from "@/lib/calculations";
import {
  FontAwesomeIcon,
  iconAlertTriangle,
  iconCheck,
  iconCircleCheck,
  iconLoader2,
  iconX,
} from "@/lib/icons";
import {
  useEffect,
  useState,
} from "react";

/**
 * Cartão de confirmação do lançamento que eu montei a partir da
 * conversa. Nada entra no app sem o toque em "Confirmar": o cartão
 * mostra o valor grande e tabular, os detalhes em linhas com
 * divisória fina (sem caixinha dentro de caixinha) e os dois
 * caminhos — confirmar em limão, cancelar discreto. Depois de
 * lançado, vira um recibo quieto com "Desfazer"; cancelado e
 * desfeito esmaecem sem sumir, para a conversa continuar contando
 * a história certa. O mesmo cartão serve o chat cheio e a
 * miniatura, sem quebrar gesto nem ações da resposta.
 */
export function BinoProposalCard({
  message,
  undoing = false,
  onConfirm,
  onCancel,
  onUndo,
}: {
  message: BinoChatMessage;
  /** Desfazer em andamento (o estado "salvo" continua na tela). */
  undoing?: boolean;
  onConfirm: (fullTank?: boolean, kmCurrent?: number) => void;
  onCancel: () => void;
  onUndo: () => void;
}) {
  const proposal = message.proposal;
  // Tanque cheio/parcial: vem marcado quando ele já disse (coleta,
  // legenda ou notinha) e dá pra trocar no cartão; sem marcação
  // (cartão antigo), só confirma depois de escolher — a média só
  // fecha entre tanques cheios, então nunca assumo um lado.
  const [fullTankChoice, setFullTankChoice] = useState<boolean | undefined>(
    proposal?.fullTank,
  );
  useEffect(() => {
    setFullTankChoice(proposal?.fullTank);
    // Só troca de cartão reseta a escolha; trocar no cartão não.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal?.idempotencyKey]);
  const [kmText, setKmText] = useState(
    proposal?.kmCurrent ? String(proposal.kmCurrent) : "",
  );
  useEffect(() => {
    setKmText(proposal?.kmCurrent ? String(proposal.kmCurrent) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal?.idempotencyKey]);
  if (!proposal) return null;
  const status = message.proposalStatus ?? "pendente";
  const copy = BINO_PROPOSAL_COPY[proposal.kind];
  const valueLabel = `${copy.sign} ${formatCurrency(proposal.value)}`;
  const faded =
    status === "cancelado" || status === "desfeito" || status === "recusado";
  // Confirmação enviada sem resposta: pode ter lançado. Sem
  // Cancelar (cancelar afirmaria "não lancei nada"); só tentar de
  // novo, que a idempotência torna seguro.
  const uncertain = status === "erro" && message.proposalUncertain === true;
  const needsTankChoice =
    proposal?.kind === "abastecimento" && fullTankChoice === undefined;
  const kmValue = Number(kmText.replace(/\D/g, ""));
  const needsKm =
    proposal?.kind === "abastecimento" &&
    !(kmValue > 0 && kmValue <= 9_999_999);

  const details = proposalDetails(proposal, status);

  const primaryButton = BINO_CARD_PRIMARY_BUTTON;
  const ghostButton = BINO_CARD_GHOST_BUTTON;

  return (
    <div
      data-testid="bino-proposal-card"
      role="group"
      aria-label={`${copy.title} de ${formatCurrency(proposal.value)} na viagem ${proposal.tripLabel}`}
      className={`mt-2 w-full min-w-0 rounded-[20px] border border-border bg-card p-4 shadow-sm transition-opacity duration-200 ${faded ? "opacity-60" : ""}`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-text"
        >
          <FontAwesomeIcon icon={copy.icon} className="h-[18px] w-[18px]" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-black leading-tight text-foreground">
          {copy.title}
          <span className="block truncate text-xs font-semibold text-muted-foreground">
            {status === "salvo"
              ? "Já entrou na viagem"
              : status === "cancelado"
                ? "Não lancei nada"
                : status === "desfeito"
                  ? "Tirei da viagem"
                  : status === "recusado"
                    ? "Não lancei nada"
                    : uncertain
                      ? "Não sei se lançou"
                      : "Confere antes de eu lançar"}
          </span>
        </p>
      </div>

      <p
        data-testid="bino-proposal-value"
        className={`mt-3 text-[28px] font-black leading-none tabular-nums tracking-tight ${
          proposal.kind === "frete" ? "text-primary-text" : "text-foreground"
        }`}
      >
        {valueLabel}
      </p>

      <dl className="mt-3">
        {details.map((detail) => (
          <div
            key={detail.label}
            className="flex items-baseline justify-between gap-4 border-t border-border/60 py-2 first:border-t-0 first:pt-0"
          >
            <dt className="min-w-0 flex-1 text-xs font-semibold text-muted-foreground">
              {detail.label}
            </dt>
            <dd className="min-w-0 break-words text-right text-sm font-bold tabular-nums text-foreground">
              {detail.value}
            </dd>
          </div>
        ))}
      </dl>

      {proposal.kind === "abastecimento" &&
        (status === "pendente" || status === "erro" || status === "salvando") && (
          <div className="mt-3 border-t border-border/60 pt-3">
            <p className="text-sm font-bold text-foreground">
              Foi tanque cheio?
            </p>
            <p className="text-xs font-semibold text-muted-foreground">
              Isso decide se a média fecha.
            </p>
            <div
              className="mt-2 grid grid-cols-2 gap-2"
              role="group"
              aria-label="Foi tanque cheio ou parcial?"
            >
              {(
                [
                  { value: true, label: "Tanque cheio" },
                  { value: false, label: "Parcial" },
                ] as const
              ).map((option) => {
                const selected = fullTankChoice === option.value;
                return (
                  <button
                    key={option.label}
                    type="button"
                    data-testid={
                      option.value
                        ? "bino-proposal-tank-full"
                        : "bino-proposal-tank-partial"
                    }
                    aria-pressed={selected}
                    disabled={status === "salvando" || uncertain}
                    onClick={() => setFullTankChoice(option.value)}
                    className={`flex min-h-11 items-center justify-center rounded-full border px-3 text-sm font-bold transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50 ${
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
            <label className="mt-3 block text-sm font-bold text-foreground">
              Km do painel
              <input
                data-testid="bino-proposal-km"
                inputMode="numeric"
                value={kmText}
                disabled={status === "salvando" || uncertain}
                onChange={(event) =>
                  setKmText(event.target.value.replace(/\D/g, "").slice(0, 7))
                }
                placeholder="Ex.: 123456"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
              />
            </label>
          </div>
        )}

      {(status === "erro" || status === "salvo" || status === "recusado") && message.proposalError && (
        <p
          role="alert"
          data-testid="bino-proposal-error"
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
            data-testid="bino-proposal-confirm"
            aria-label={
              status === "erro"
                ? `Tentar de novo lançar ${formatCurrency(proposal.value)}`
                : `Confirmar lançamento de ${formatCurrency(proposal.value)}`
            }
            disabled={status === "salvando" || needsTankChoice || needsKm}
            onClick={() => onConfirm(fullTankChoice, kmValue)}
            className={primaryButton}
          >
            {status === "salvando" ? (
              <>
                <FontAwesomeIcon
                  icon={iconLoader2}
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                Lançando…
              </>
            ) : status === "erro" ? (
              "Tentar de novo"
            ) : (
              <>
                <FontAwesomeIcon icon={iconCheck} className="h-4 w-4" aria-hidden="true" />
                Confirmar
              </>
            )}
          </button>
          {!uncertain && (
            <button
              type="button"
              data-testid="bino-proposal-cancel"
              aria-label="Cancelar lançamento"
              disabled={status === "salvando"}
              onClick={onCancel}
              className={ghostButton}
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
            Tá lançado
          </p>
          <button
            type="button"
            data-testid="bino-proposal-undo"
            aria-label="Desfazer lançamento"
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
          Não lançado
        </p>
      )}
    </div>
  );
}
