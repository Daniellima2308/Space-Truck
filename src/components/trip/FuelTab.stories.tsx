import type { Meta, StoryObj } from "@storybook/react-vite";
import { FuelTab } from "@/components/trip/FuelTab";
import type { Trip } from "@/types";
import { AuthProvider } from "@/context/AuthContext";

const trip: Trip = {
  id: "11111111-1111-4111-8111-111111111111",
  vehicleId: "22222222-2222-4222-8222-222222222222",
  status: "open",
  freights: [],
  fuelings: [],
  expenses: [],
  personalExpenses: [],
  createdAt: "2026-12-14T10:00:00Z",
  estimatedDistance: 1000,
};

const meta = {
  title: "Viagem/Abastecimento manual",
  component: FuelTab,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <AuthProvider>
        <Story />
      </AuthProvider>
    ),
  ],
  args: {
    trip,
    isOpen: true,
    addFueling: async () => {},
    updateFueling: async () => {},
    deleteFueling: async () => {},
  },
} satisfies Meta<typeof FuelTab>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Formulário fechado; abre no botão "Adicionar abastecimento". */
export const Fechado: Story = {};

/**
 * Pergunta sempre, sem chavinha esquecida: dois botões grandes,
 * nenhum pré-marcado, salvar só depois de escolher.
 */
export const NovoAbastecimento: Story = {
  play: async ({ canvasElement }) => {
    const button = Array.from(
      canvasElement.querySelectorAll("button"),
    ).find((entry) => entry.textContent?.includes("Adicionar abastecimento"));
    button?.click();
  },
};
