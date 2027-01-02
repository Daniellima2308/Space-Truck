// Áudio do Bino: limites, tempo e dono único da voz (extraído de
// BinoChat.tsx na quebra por responsabilidade, quality/max-lines=350).
import { saveBinoConversations } from "@/lib/binoChat";


// Áudio gravado: no máximo 60 segundos por vez, e só vira data: (que
// sobrevive ao fechar o app) se for bem curto — 100 KB de áudio viram
// ~133 KB em base64, e todas as conversas ficam numa única chave do
// celular (limite ~5 MB): com o limite antigo de 800 KB, uns 4 áudios
// já estouravam a cota e o histórico parava de salvar sem avisar.
// Áudio maior que isso fica só nesta sessão, e se o celular não tiver
// espaço o save descarta o áudio e avisa (ver saveBinoConversations).
export const MAX_AUDIO_SECONDS = 60;
export const MAX_AUDIO_DATA_URL_BYTES = 100_000;

export function formatAudioTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

// Uma voz por vez: começar a ouvir outra resposta (ou o player)
// interrompe a que tá tocando, igual rádio: um de cada vez.
let stopActiveBinoVoice: (() => void) | null = null;
export function claimBinoVoice(stop: () => void) {
  if (stopActiveBinoVoice && stopActiveBinoVoice !== stop) {
    stopActiveBinoVoice();
  }
  stopActiveBinoVoice = stop;
}
export function releaseBinoVoice(stop: () => void) {
  if (stopActiveBinoVoice === stop) stopActiveBinoVoice = null;
}

/** Para a voz que estiver tocando, se houver (fechar o chat, gravar). */
export function stopBinoVoice() {
  stopActiveBinoVoice?.();
}
