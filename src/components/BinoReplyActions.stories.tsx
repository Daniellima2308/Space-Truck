import { useEffect, useRef, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { BinoAudioBubble, BinoReplyActions } from "@/components/BinoChat";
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
    <div className="flex">
      <div className="flex w-full flex-col">
        <div className="text-[15px] leading-relaxed text-foreground">
          {message.text}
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

function VoiceDemo() {
  return (
    <div className="flex w-full max-w-md flex-col">
      <span className="mb-2 block rounded-[1.4rem] rounded-bl-md bg-muted px-4 py-3">
        <BinoAudioBubble
          src="data:audio/wav;base64,AAAA"
          durationSeconds={8}
          transcript=""
          voiceLabel="Minha voz"
        />
      </span>
      <div className="text-[15px] leading-relaxed text-foreground">
        {baseMessage.text}
      </div>
      <BinoReplyActions
        message={baseMessage}
        copied={false}
        redoDisabled={false}
        onCopy={() => undefined}
        onRate={() => undefined}
        onRegenerate={() => undefined}
      />
    </div>
  );
}

export const RespostaFalada: Story = {
  render: () => <VoiceDemo />,
};
