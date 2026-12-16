import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { TankCapacityCard } from "@/components/trip/TankCapacityCard";
import { estimateTankCapacity } from "@/lib/tankCapacity";

const full = (liters: number) => ({ liters, fullTank: true });

const fuelings = [
  { liters: 260, kmCurrent: 97000, fullTank: true, date: "2026-11-20" },
  { liters: 262, kmCurrent: 97800, fullTank: true, date: "2026-11-27" },
  { liters: 268, kmCurrent: 98600, fullTank: true, date: "2026-12-04" },
  { liters: 260, kmCurrent: 99400, fullTank: true, date: "2026-12-08" },
  { liters: 266, kmCurrent: 100200, fullTank: true, date: "2026-12-12" },
  { liters: 258, kmCurrent: 101000, fullTank: true, date: "2026-12-15" },
];

/** Último lançamento parcial: a conta ancora nele, tanque pela metade. */
const meioTanque = [
  ...fuelings,
  { liters: 10, kmCurrent: 101450, fullTank: false, date: "2026-12-16" },
];

/** Último lançamento antigo: linha da conta âmbar, conta pode estar velha. */
const contaAntiga = [
  ...fuelings,
  { liters: 10, kmCurrent: 101450, fullTank: false, date: "2026-12-10" },
];

/** Rodou muito depois do último cheio: nível baixo, aviso de reserva. */
const naReserva = [
  ...fuelings,
  { liters: 5, kmCurrent: 101700, fullTank: false, date: "2026-12-16" },
];

const meta = {
  title: "Viagem/Diesel estimado agora",
  component: TankCapacityCard,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-md p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TankCapacityCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MeioTanque: Story = {
  args: {
    estimate: estimateTankCapacity(meioTanque)!,
    fuelings: meioTanque,
    now: new Date(2026, 11, 16),
  },
};

export const MeioTanqueExpandido: Story = {
  args: MeioTanque.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { expanded: false }));
    await userEvent.type(
      canvas.getByLabelText(/Vou abastecer daqui a/),
      "150",
    );
  },
};

export const ContaAntiga: Story = {
  args: {
    estimate: estimateTankCapacity(contaAntiga)!,
    fuelings: contaAntiga,
    now: new Date(2026, 11, 16),
  },
};

export const TanqueCheio: Story = {
  args: {
    estimate: estimateTankCapacity(fuelings)!,
    fuelings,
  },
};

export const NaReserva: Story = {
  args: {
    estimate: estimateTankCapacity(naReserva)!,
    fuelings: naReserva,
    now: new Date(2026, 11, 16),
  },
};

export const DeveSer: Story = {
  args: {
    estimate: estimateTankCapacity([full(260), full(262), full(268)])!,
  },
};

export const AindaConhecendo: Story = {
  args: {
    estimate: estimateTankCapacity([full(268), full(240)])!,
  },
};
