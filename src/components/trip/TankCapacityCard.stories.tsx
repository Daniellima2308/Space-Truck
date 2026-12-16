import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { TankCapacityCard } from "@/components/trip/TankCapacityCard";
import { estimateTankCapacity } from "@/lib/tankCapacity";

const full = (liters: number) => ({ liters, fullTank: true });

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
  },
};

export const CravadoExpandido: Story = {
  args: Cravado.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button"));
  },
};

export const AindaConhecendo: Story = {
  args: {
    estimate: estimateTankCapacity([full(268), full(240)])!,
  },
};
