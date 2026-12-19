import { useState } from "react";
import { toast } from "@/hooks/use-toast";
import {
  sendSupportMessage,
  supportResultToast,
  SUPPORT_MESSAGE_MAX_LENGTH,
} from "@/lib/supportMessage";

export function SupportModal({
  kind,
  title,
  placeholder,
  buttonLabel,
  buttonClassName,
  onClose,
}: Readonly<{
  kind: "Dúvida" | "Sugestão";
  title: string;
  placeholder: string;
  buttonLabel: string;
  buttonClassName: string;
  onClose: () => void;
}>) {
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSend = async () => {
    if (!message.trim()) return;
    setSubmitting(true);
    try {
      const result = await sendSupportMessage(kind, message);
      const feedback = supportResultToast(result, kind);
      toast({
        title: feedback.title,
        description: feedback.description,
        ...(feedback.failed ? { variant: "destructive" as const } : {}),
      });
      if (feedback.failed) return;
      setMessage("");
      onClose();
    } catch {
      toast({
        title: "Erro ao enviar",
        description: "Tente novamente. Teu texto continua aqui.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <button
        type="button"
        aria-label="Fechar"
        className="absolute inset-0 cursor-default"
        onClick={() => { if (!submitting) onClose(); }}
      />
      <dialog
        open
        aria-label={title}
        className="relative bg-card border border-border rounded-2xl p-6 w-full max-w-sm space-y-4 text-foreground"
      >
        <h3 className="text-lg font-bold">{title}</h3>
        <textarea
          placeholder={placeholder}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
          className="input-field w-full min-h-[120px] text-base"
        />
        <button
          onClick={handleSend}
          disabled={submitting || !message.trim()}
          className={`${buttonClassName} w-full rounded-xl py-3 font-bold disabled:opacity-50`}
        >
          {submitting ? "Enviando..." : buttonLabel}
        </button>
      </dialog>
    </div>
  );
}
