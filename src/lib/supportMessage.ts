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
    return {
      status: "failed",
      message:
        "Não consegui enviar agora. Teu texto continua aqui, tenta de novo.",
    };
  }
  if (data?.notified === false) return { status: "stored_not_notified" };
  return { status: "notified" };
}
