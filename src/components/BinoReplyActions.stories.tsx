import { useEffect, useRef, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { BinoReplyActions } from "@/components/BinoChat";
import type { BinoChatMessage } from "@/lib/binoChat";

const baseMessage: BinoChatMessage = {
  id: "story-1",
  role: "bino",
  text: "Teu custo por km nessa viagem tá em R$ 2,84. O diesel foi o que mais pesou: R$ 1.240 em três abastecimentos.",
  createdAt: new Date().toISOString(),
};

function Demo() {
  const [message, setMessage] = useState(baseMessage);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <div className="flex gap-2">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-lime-300 to-green-500 text-base font-black text-black">
        B
      </span>
      <div className="flex max-w-[80%] flex-col">
        <div className="rounded-3xl rounded-bl-md border border-border bg-card px-4 py-3 text-sm leading-relaxed text-foreground shadow-sm">
          {message.text}
          <p className="mt-1 text-right text-[10px] font-bold text-muted-foreground">23:41</p>
        </div>
        <BinoReplyActions
          message={message}
          copied={copied}
          redoDisabled={false}
          onCopy={() => { setCopied(true); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setCopied(false), 2000); }}
          onRate={(feedback) =>
            setMessage((m) => ({ ...m, feedback: m.feedback === feedback ? undefined : feedback }))
          }
          onRegenerate={() => undefined}
        />
      </div>
    </div>
  );
}

const meta = {
  title: "Bino/Ações da resposta",
  component: Demo,
  tags: ["autodocs"],
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Padrao: Story = {};
