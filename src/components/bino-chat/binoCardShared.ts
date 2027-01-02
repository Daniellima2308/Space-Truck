// Cartões do Bino: botões, textos e detalhes compartilhados
// (extraídos de BinoChat.tsx na quebra por responsabilidade).
import {
  BinoBatchItemDraft,
  BinoBatchProposal,
  BinoChatMessage,
} from "@/lib/binoChat";
import {
  formatCurrency,
  formatNumber,
} from "@/lib/calculations";
import {
  iconFuel,
  iconReceipt,
  iconRoute,
} from "@/lib/icons";

// Botões dos cartões do chat: confirmar em limão (ação principal),
// cancelar discreto. Mesmo padrão no lançamento e na habilidade.
export const BINO_CARD_PRIMARY_BUTTON =
  "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-black text-primary-foreground shadow-sm transition-all duration-150 hover:brightness-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-60";
export const BINO_CARD_GHOST_BUTTON =
  "flex min-h-12 items-center justify-center rounded-full border border-border px-5 text-sm font-bold text-foreground transition-all duration-150 hover:bg-foreground/[0.06] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-50";
export const BINO_CARD_UNDO_BUTTON =
  "flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-bold text-muted-foreground transition-all duration-150 hover:bg-foreground/[0.06] hover:text-foreground active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50";

export const BINO_PROPOSAL_COPY = {
  despesa: { title: "Lançar despesa", icon: iconReceipt, sign: "−" },
  abastecimento: { title: "Lançar abastecimento", icon: iconFuel, sign: "−" },
  frete: { title: "Lançar frete", icon: iconRoute, sign: "+" },
} as const;

export function formatProposalDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export const BINO_BATCH_KIND_LABEL = {
  despesa: "Despesa",
  abastecimento: "Abastecimento",
  frete: "Frete",
} as const;

export function formatBatchValueText(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

export function batchDraftsFrom(batch: BinoBatchProposal): BinoBatchItemDraft[] {
  return batch.items.map((item) => ({
    valueText: formatBatchValueText(item.value),
    fullTank: item.fullTank,
    kmText: item.kmCurrent ? String(item.kmCurrent) : "",
  }));
}


export function signedCurrency(value: number): string {
  if (value > 0) return `+ ${formatCurrency(value)}`;
  if (value < 0) return `− ${formatCurrency(Math.abs(value))}`;
  return formatCurrency(0);
}

// Linhas de detalhe do cartão de lançamento, na ordem da tela.
export function proposalDetails(
  proposal: NonNullable<BinoChatMessage["proposal"]>,
  status: string,
): Array<{ label: string; value: string }> {
  const details: Array<{ label: string; value: string }> = [];
  if (proposal.kind === "frete") {
    if (proposal.origin || proposal.destination) {
      details.push({
        label: "Rota",
        value: [proposal.origin, proposal.destination]
          .filter(Boolean)
          .join(" → "),
      });
    }
  }
  if (proposal.kind === "abastecimento") {
    if (proposal.station) {
      details.push({ label: "Posto", value: proposal.station });
    }
    if (proposal.liters !== undefined) {
      details.push({
        label: "Litros",
        value: `${formatNumber(proposal.liters)} L · ${formatCurrency(proposal.value / proposal.liters)}/L`,
      });
    }
    if (proposal.kmCurrent !== undefined && status !== "pendente" && status !== "erro") {
      details.push({
        label: "Km do painel",
        value: proposal.kmCurrent.toLocaleString("pt-BR"),
      });
    }
    if (
      proposal.fullTank !== undefined &&
      status !== "pendente" &&
      status !== "erro"
    ) {
      details.push({
        label: "Tanque",
        value: proposal.fullTank ? "Cheio" : "Parcial",
      });
    }
  }
  if (proposal.kind === "despesa" && proposal.categoryLabel) {
    details.push({ label: "Categoria", value: proposal.categoryLabel });
  }
  if (proposal.description) {
    details.push({ label: "Descrição", value: proposal.description });
  }
  details.push({ label: "Data", value: formatProposalDate(proposal.date) });
  details.push({ label: "Viagem", value: proposal.tripLabel });
  return details;
}
