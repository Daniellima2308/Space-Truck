import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { BinoBatchProposalCard, BinoProposalCard } from "@/components/BinoChat";
import type { BinoChatMessage } from "@/lib/binoChat";

const baseMessage: BinoChatMessage = {
  id: "story-cartao-1",
  role: "bino",
  text: "Montei a despesa pra ti. Confere aí embaixo e confirma se tiver certo.",
  createdAt: new Date().toISOString(),
  proposal: {
    kind: "despesa",
    idempotencyKey: "22222222-2222-4222-8222-222222222222",
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Osório → São Paulo",
    value: 85,
    category: "alimentacao",
    categoryLabel: "Alimentação",
    description: "Almoço no posto",
    date: "2026-12-15",
  },
  proposalStatus: "pendente",
};

function Demo({ initial }: { initial: BinoChatMessage }) {
  const [message, setMessage] = useState(initial);
  const [undoing, setUndoing] = useState(false);
  return (
    <div className="flex gap-2">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-lime-300 to-green-500 text-base font-black text-black">
        B
      </span>
      <div className="flex w-full max-w-[80%] flex-col">
        <div className="rounded-3xl rounded-bl-md border border-border bg-card px-4 py-3 text-sm leading-relaxed text-foreground shadow-sm">
          {message.text}
          <p className="mt-1 text-right text-[10px] font-bold text-muted-foreground">
            23:41
          </p>
        </div>
        <BinoProposalCard
          message={message}
          undoing={undoing}
          onConfirm={(fullTank, kmCurrent) => {
            setMessage((m) => ({
              ...m,
              proposal: m.proposal
                ? {
                    ...m.proposal,
                    ...(fullTank !== undefined ? { fullTank } : {}),
                    ...(kmCurrent !== undefined ? { kmCurrent } : {}),
                  }
                : m.proposal,
              proposalStatus: "salvando",
            }));
            window.setTimeout(
              () =>
                setMessage((m) => ({
                  ...m,
                  proposalStatus: "salvo",
                  savedRecord: { table: "expenses", id: "77777777-7777-4777-8777-777777777777" },
                  proposalError: undefined,
                })),
              900,
            );
          }}
          onCancel={() =>
            setMessage((m) => ({ ...m, proposalStatus: "cancelado" }))
          }
          onUndo={() => {
            setUndoing(true);
            window.setTimeout(() => {
              setUndoing(false);
              setMessage((m) => ({ ...m, proposalStatus: "desfeito" }));
            }, 900);
          }}
        />
      </div>
    </div>
  );
}

const meta = {
  title: "Bino/Cartão de lançamento",
  component: Demo,
  tags: ["autodocs"],
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Despesa: Story = {
  args: { initial: baseMessage },
};

export const Abastecimento: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-cartao-2",
      text: "Anotei o abastecimento. Confere o posto e os litros:",
      proposal: {
        kind: "abastecimento",
        idempotencyKey: "33333333-3333-4333-8333-333333333333",
        tripId: "11111111-1111-4111-8111-111111111111",
        tripLabel: "Osório → São Paulo",
        value: 742.8,
        station: "Posto Renascença",
        liters: 120,
        date: "2026-12-15",
      },
    },
  },
};

export const Frete: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-cartao-3",
      text: "Montei o frete dessa viagem. Confere a rota e o valor:",
      proposal: {
        kind: "frete",
        idempotencyKey: "44444444-4444-4444-8444-444444444444",
        tripId: "11111111-1111-4111-8111-111111111111",
        tripLabel: "Osório → São Paulo",
        value: 4500,
        origin: "Osório, RS",
        destination: "São Paulo, SP",
        date: "2026-12-15",
      },
    },
  },
};

export const Lancado: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-cartao-4",
      proposalStatus: "salvo",
      savedRecord: { table: "expenses", id: "77777777-7777-4777-8777-777777777777" },
    },
  },
};

export const ErroSemSinal: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-cartao-5",
      proposalStatus: "erro",
      proposalError:
        "Sem sinal agora, então não lancei nada. Confirma de novo quando o sinal voltar — se já tiver lançado, não lança duas vezes.",
    },
  },
};

export const Cancelado: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-cartao-6",
      proposalStatus: "cancelado",
    },
  },
};

export const Recusado: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-cartao-7",
      proposalStatus: "recusado",
      proposalError:
        "Essa viagem já foi encerrada, então não lancei nada nela. Abre uma viagem nova e me pede de novo.",
    },
  },
};

export const NotinhaAbastecimento: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-cartao-8",
      text:
        "Li no comprovante: abastecimento · R$ 700,00 · 150 litros · posto Graal · tanque cheio · km 100.900 · 14/12/2026.\n\nMontei o cartão com o que li no comprovante. Confira aí embaixo e confirme se estiver certo. Nada entra antes do seu toque. Se algo estiver errado, cancele e me fale o certo.",
      proposal: {
        kind: "abastecimento",
        idempotencyKey: "55555555-5555-4555-8555-555555555555",
        tripId: "11111111-1111-4111-8111-111111111111",
        tripLabel: "Osório → São Paulo",
        value: 700,
        station: "Graal",
        liters: 150,
        fullTank: true,
        kmCurrent: 100900,
        date: "2026-12-14",
      },
    },
  },
};

const batchMessage: BinoChatMessage = {
  id: "story-lote-1",
  role: "bino",
  text: "Montei os lançamentos para você. Confere aí embaixo e confirma se tiver certo.",
  createdAt: new Date().toISOString(),
  batchProposal: {
    idempotencyKey: "66666666-6666-4666-8666-666666666666",
    tripId: "11111111-1111-4111-8111-111111111111",
    tripLabel: "Osório → São Paulo",
    version: 1,
    items: [
      {
        kind: "despesa",
        idempotencyKey: "77777777-7777-4777-8777-777777777777",
        tripId: "11111111-1111-4111-8111-111111111111",
        tripLabel: "Osório → São Paulo",
        value: 85,
        category: "alimentacao",
        categoryLabel: "Alimentação",
        description: "Almoço no posto",
        date: "2026-12-15",
      },
      {
        kind: "abastecimento",
        idempotencyKey: "88888888-8888-4888-8888-888888888888",
        tripId: "11111111-1111-4111-8111-111111111111",
        tripLabel: "Osório → São Paulo",
        value: 742.8,
        station: "Posto Renascença",
        liters: 120,
        date: "2026-12-15",
      },
      {
        kind: "frete",
        idempotencyKey: "99999999-9999-4999-8999-999999999999",
        tripId: "11111111-1111-4111-8111-111111111111",
        tripLabel: "Osório → São Paulo",
        value: 4500,
        origin: "Osório, RS",
        destination: "São Paulo, SP",
        date: "2026-12-15",
      },
    ],
  },
  proposalStatus: "pendente",
};

function BatchDemo({ initial }: { initial: BinoChatMessage }) {
  const [message, setMessage] = useState(initial);
  const [undoing, setUndoing] = useState(false);
  return (
    <div className="flex w-full max-w-md flex-col">
      <BinoBatchProposalCard
        message={message}
        undoing={undoing}
        onConfirm={(batchProposal) => {
          setMessage((m) => ({ ...m, batchProposal, proposalStatus: "salvando" }));
          window.setTimeout(
            () =>
              setMessage((m) => ({
                ...m,
                proposalStatus: "salvo",
                savedRecords: [
                  { table: "expenses", id: "77777777-7777-4777-8777-777777777777" },
                  { table: "fuelings", id: "88888888-8888-4888-8888-888888888888" },
                  { table: "freights", id: "99999999-9999-4999-8999-999999999999" },
                ],
                proposalError: undefined,
              })),
            900,
          );
        }}
        onCancel={() =>
          setMessage((m) => ({ ...m, proposalStatus: "cancelado" }))
        }
        onDraftsChange={(batchDrafts) =>
          setMessage((m) => ({
            ...m,
            batchDrafts,
            batchDraftsKey: m.batchProposal?.idempotencyKey,
          }))
        }
        onUndo={() => {
          setUndoing(true);
          window.setTimeout(() => {
            setUndoing(false);
            setMessage((m) => ({ ...m, proposalStatus: "desfeito" }));
          }, 900);
        }}
      />
    </div>
  );
}

export const Lote: Story = {
  args: { initial: batchMessage },
  render: (args) => <BatchDemo initial={args.initial} />,
};

export const LoteLancado: Story = {
  args: {
    initial: {
      ...batchMessage,
      id: "story-lote-2",
      proposalStatus: "salvo",
      savedRecords: [
        { table: "expenses", id: "77777777-7777-4777-8777-777777777777" },
        { table: "fuelings", id: "88888888-8888-4888-8888-888888888888" },
        { table: "freights", id: "99999999-9999-4999-8999-999999999999" },
      ],
    },
  },
  render: (args) => <BatchDemo initial={args.initial} />,
};
