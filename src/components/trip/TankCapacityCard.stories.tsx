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

const meta = {
  title: "Viagem/Tamanho do tanque",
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

export const Cravado: Story = {
  args: {
    estimate: estimateTankCapacity([
      full(255),
      full(262),
      full(268),
      full(260),
      full(266),
      full(258),
    ])!,
    fuelings,
  },
};

export const CravadoExpandido: Story = {
  args: Cravado.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button"));
    await userEvent.type(
      canvas.getByLabelText(/Km atual/),
      "101450",
    );
    await userEvent.type(
      canvas.getByLabelText(/Abasteço daqui a/),
      "150",
    );
  },
};

export const AindaConhecendo: Story = {
  args: {
    estimate: estimateTankCapacity([full(268), full(240)])!,
  },
};
