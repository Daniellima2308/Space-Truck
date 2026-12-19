import { supabase } from "@/integrations/supabase/client";

export const SUPPORT_MESSAGE_MAX_LENGTH = 5000;

export type SupportSendResult =
  | { status: "notified" }
  | { status: "stored_not_notified" }
  | { status: "failed"; message: string };

/**
 * Envia dúvida/sugestão e traduz a resposta da função sem fingir sucesso:
 * erro HTTP preserva o rascunho (quem chama não limpa), e notified:false
 * avisa que gravou mas o e-mail de aviso não saiu.
 */
export async function sendSupportMessage(
  subjectType: "Dúvida" | "Sugestão",
  message: string,
): Promise<SupportSendResult> {
  const { data, error } = await supabase.functions.invoke(
    "send-contact-email",
    { body: { subject_type: subjectType, message: message.trim() } },
  );
  if (error) {
    const status = (error as { context?: { status?: number } }).context
      ?.status;
    return {
      status: "failed",
      message:
        status === 429
          ? "Limite diário de mensagens atingido. Teu texto continua aqui; tenta amanhã."
          : "Não consegui confirmar o envio. Teu texto continua aqui; confere antes de reenviar pra não duplicar.",
    };
  }
  if (data?.notified === false) return { status: "stored_not_notified" };
  return { status: "notified" };
}

export function supportResultToast(
  result: SupportSendResult,
  kind: "Dúvida" | "Sugestão",
): { title: string; description: string; failed: boolean } {
  if (result.status === "failed") {
    return { title: "Erro ao enviar", description: result.message, failed: true };
  }
  const noun = kind === "Dúvida" ? "Mensagem" : "Sugestão";
  let description =
    `${noun} guardada. O aviso por e-mail não saiu agora, mas ela ficou registrada.`;
  if (result.status === "notified") {
    description =
      kind === "Dúvida"
        ? "Nossa equipe vai responder em breve."
        : "Obrigado pelo feedback!";
  }
  return { title: `${noun} enviada!`, description, failed: false };
}
