// Situação do avatar do Bino a partir do estado do chat
// (extraída de BinoChat.tsx na quebra por responsabilidade).
import type { BinoSituation } from "@/lib/binoAnimations";

export function headerSituation(state: {
  recording: boolean;
  speaking?: boolean;
  sending: boolean;
  thinkingLong: boolean;
  typing?: boolean;
  error?: boolean;
  reaction?: BinoSituation | null;
  online: boolean;
}): BinoSituation {
  if (state.recording) return "ouvindo";
  if (state.speaking) return "falando";
  if (state.sending) return state.thinkingLong ? "confuso" : "pensando";
  if (state.typing) return "digitando";
  if (state.error) return "erro";
  if (state.reaction) return state.reaction;
  return state.online ? "repouso" : "sem-sinal";
}
