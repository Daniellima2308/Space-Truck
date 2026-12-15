import { useEffect, useMemo } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import { AuthContext } from "@/context/auth-context";
import { BinoChat } from "@/components/BinoChat";

const now = new Date();
const iso = (daysAgo: number) =>
  new Date(now.getTime() - daysAgo * 86_400_000).toISOString();

const seeded = [
  {
    id: "story-1",
    title: "Só avaliando o meu custo por km",
    createdAt: iso(0),
    updatedAt: iso(0),
    messages: [
      { id: "m1", role: "user", text: "Só avaliando o meu custo por km", createdAt: iso(0) },
      {
        id: "m2",
        role: "bino",
        text: "Teu custo por km nessa viagem tá em **R$ 2,84**. O diesel foi o que mais pesou: R$ 1.240 em três abastecimentos.\n\nQuer que eu compare com a viagem passada?",
        createdAt: iso(0),
      },
    ],
  },
  {
    id: "story-2",
    title: "Opa",
    createdAt: iso(1),
    updatedAt: iso(1),
    messages: [
      { id: "m3", role: "user", text: "Opa", createdAt: iso(1) },
      { id: "m4", role: "bino", text: "Opa, e aí? De volta na estrada? O que tu precisa agora?", createdAt: iso(1) },
    ],
  },
  {
    id: "story-3",
    title: "Tem blitz na BR-101?",
    createdAt: iso(1),
    updatedAt: iso(1),
    messages: [
      { id: "m5", role: "user", text: "Tem blitz na BR-101?", createdAt: iso(1) },
      { id: "m6", role: "bino", text: "Não tenho aviso ao vivo de blitz, mas no Space PX a galera posta em tempo real.", createdAt: iso(1) },
    ],
  },
  {
    id: "story-4",
    title: "Quanto gasto de pedágio até SP?",
    createdAt: iso(2),
    updatedAt: iso(2),
    messages: [
      { id: "m7", role: "user", text: "Quanto gasto de pedágio até SP?", createdAt: iso(2) },
      { id: "m8", role: "bino", text: "De Osório a São Paulo, no teu eixo, fica perto de R$ 310. Quer o detalhe praça a praça?", createdAt: iso(2) },
    ],
  },
];

localStorage.setItem("bino-chats:v1:conta-story", JSON.stringify(seeded));

function Demo() {
  useEffect(() => {
    const timer = setTimeout(() => {
      document
        .querySelector<HTMLElement>('[data-testid="bino-chat-button"]')
        ?.click();
    }, 50);
    return () => clearTimeout(timer);
  }, []);
  const authValue = useMemo(
    () => ({
      user: { id: "conta-story" } as User,
      session: null,
      loading: false,
      signOut: async () => undefined,
    }),
    [],
  );
  return (
    <MemoryRouter>
      <AuthContext.Provider value={authValue}>
        <div className="min-h-[80vh]">
          <BinoChat />
        </div>
      </AuthContext.Provider>
    </MemoryRouter>
  );
}

const meta = {
  title: "Bino/Chat completo",
  component: Demo,
  parameters: { mobileFrame: false },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Padrao: Story = {};
