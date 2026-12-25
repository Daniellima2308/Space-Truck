import { useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { BinoSkillCard, BinoSummaryCard } from "@/components/BinoChat";
import type { BinoChatMessage, BinoTripSummary } from "@/lib/binoChat";

const baseMessage: BinoChatMessage = {
  id: "story-habilidade-1",
  role: "bino",
  text: "Montei a abertura da viagem pra ti. Confere o caminhão e confirma se tiver certo.",
  createdAt: new Date().toISOString(),
  skillProposal: {
    name: "abrir_viagem",
    idempotencyKey: "77777777-7777-4777-8777-777777777777",
    vehicleId: "88888888-8888-4888-8888-888888888888",
    vehicleLabel: "1513 truck grade baixa",
  },
  proposalStatus: "pendente",
};

const summaryComMedia: BinoTripSummary = {
  tripLabel: "Osório → São Paulo",
  freightsCount: 3,
  freightsTotal: 12450,
  commissionsTotal: 2116.5,
  expensesCount: 7,
  expensesTotal: 843.2,
  fuelingsCount: 4,
  fuelingsTotal: 2890.4,
  litersTotal: 462,
  balance: 6599.9,
  averageKmPerLiter: 3.2,
  distanceKm: 1478,
  distanceSource: "rodada",
  personalExpensesTotal: 45,
};

function Bubble({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-lime-300 to-green-500 text-base font-black text-black">
        B
      </span>
      <div className="flex w-full max-w-[80%] flex-col">
        <div className="rounded-3xl rounded-bl-md border border-border bg-card px-4 py-3 text-sm leading-relaxed text-foreground shadow-sm">
          {text}
          <p className="mt-1 text-right text-[10px] font-bold text-muted-foreground">
            08:47
          </p>
        </div>
        {children}
      </div>
    </div>
  );
}

function SkillDemo({ initial }: { initial: BinoChatMessage }) {
  const [message, setMessage] = useState(initial);
  const [undoing, setUndoing] = useState(false);
  return (
    <Bubble text={message.text}>
      {message.summary && <BinoSummaryCard summary={message.summary} />}
      <BinoSkillCard
        message={message}
        undoing={undoing}
        onConfirm={() => {
          setMessage((m) => ({ ...m, proposalStatus: "salvando" }));
          window.setTimeout(
            () =>
              setMessage((m) => ({
                ...m,
                proposalStatus: "salvo",
                savedRecord: {
                  table: "trips",
                  id: "99999999-9999-4999-8999-999999999999",
                },
                proposalError: undefined,
              })),
            900,
          );
        }}
        onCancel={() =>
          setMessage((m) => ({ ...m, proposalStatus: "cancelado" }))
        }
        onOpenTrip={() => {}}
        onUndo={() => {
          setUndoing(true);
          window.setTimeout(() => {
            setUndoing(false);
            setMessage((m) => ({ ...m, proposalStatus: "desfeito" }));
          }, 900);
        }}
      />
    </Bubble>
  );
}

function SummaryDemo({ summary }: { summary: BinoTripSummary }) {
  return (
    <Bubble text="Fechei as contas da viagem pra ti. Olha como tá:">
      <BinoSummaryCard summary={summary} />
    </Bubble>
  );
}

const meta = {
  title: "Bino/Habilidades e resumo",
  component: SkillDemo,
  tags: ["autodocs"],
} satisfies Meta<typeof SkillDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AbrirViagemPendente: Story = {
  args: { initial: baseMessage },
};

export const AbrirViagemPendenteClaro: Story = {
  args: { initial: baseMessage },
  globals: { theme: "light" },
};

export const AbrirViagemAberta: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-habilidade-2",
      proposalStatus: "salvo",
      savedRecord: {
        table: "trips",
        id: "99999999-9999-4999-8999-999999999999",
      },
    },
  },
};

export const AbrirViagemErroIncerto: Story = {
  args: {
    initial: {
      ...baseMessage,
      id: "story-habilidade-3",
      proposalStatus: "erro",
      proposalUncertain: true,
      proposalError:
        "Não sei se abri essa viagem. Toca em tentar de novo — se já tiver aberto, não abre duas vezes.",
    },
  },
};

const closeMessage: BinoChatMessage = {
  id: "story-habilidade-fechar-1",
  role: "bino",
  text: "Montei o resumo final da viagem aí embaixo. Tem 1 frete planejado pendente: se confirmar, ele fica fora do consolidado final e continua lançado na viagem, sem apagar nada.",
  createdAt: new Date().toISOString(),
  skillProposal: {
    name: "fechar_viagem",
    idempotencyKey: "66666666-6666-4666-8666-666666666666",
    tripId: "22222222-2222-4222-8222-222222222222",
    tripLabel: "Osório → São Paulo",
    vehicleLabel: "1513 truck grade baixa",
    arrivalKm: 202000,
    plannedFreights: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        label: "São Paulo → Curitiba",
      },
    ],
    activeFreightLabel: "Osório → São Paulo",
  },
  proposalStatus: "pendente",
  // O texto promete o resumo final aí embaixo: a story mostra o
  // resumo junto do cartão, igual à conversa real.
  summary: summaryComMedia,
};

export const FecharViagemPendente: Story = {
  args: { initial: closeMessage },
};

export const FecharViagemPendenteClaro: Story = {
  args: { initial: closeMessage },
  globals: { theme: "light" },
};

export const ResumoComMedia: StoryObj<typeof SummaryDemo> = {
  render: () => <SummaryDemo summary={summaryComMedia} />,
};

export const ResumoComMediaClaro: StoryObj<typeof SummaryDemo> = {
  render: () => <SummaryDemo summary={summaryComMedia} />,
  globals: { theme: "light" },
};

export const ResumoSemMedia: StoryObj<typeof SummaryDemo> = {
  render: () => (
    <SummaryDemo
      summary={{
        ...summaryComMedia,
        fuelingsCount: 0,
        fuelingsTotal: 0,
        litersTotal: 0,
        balance: 9490.3,
        averageKmPerLiter: null,
        distanceKm: null,
        distanceSource: null,
        personalExpensesTotal: 0,
      }}
    />
  ),
};

export const ResumoSaldoNegativo: StoryObj<typeof SummaryDemo> = {
  render: () => (
    <SummaryDemo
      summary={{
        ...summaryComMedia,
        freightsCount: 1,
        freightsTotal: 2800,
        commissionsTotal: 476,
        balance: -1409.6,
      }}
    />
  ),
};
