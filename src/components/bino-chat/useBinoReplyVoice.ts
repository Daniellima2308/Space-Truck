// Voz da resposta do Bino: tocar, espera e aviso honesto
// (extraído de BinoReplyActions em BinoChat.tsx).
import {
  claimBinoVoice,
  releaseBinoVoice,
} from "./binoAudioShared";
import {
  BinoChatError,
  BinoChatMessage,
  callBinoVoice,
  primeBinoPxBeep,
} from "@/lib/binoChat";
import { stripBinoMarkdown } from "@/lib/binoMarkdown";
import { nextBinoVozEspera } from "@/lib/binoVozEspera";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

export function useBinoReplyVoice(
  message: BinoChatMessage,
  onSpeakingChange?: (speaking: boolean) => void,
) {
  const [speaking, setSpeakingState] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);
  // Áudio de espera ("peraí, tô na escuta") na minha voz, tocando
  // enquanto a voz de verdade carrega no sinal fraco.
  const waitingAudioRef = useRef<HTMLAudioElement | null>(null);
  const waitingTimerRef = useRef<number | null>(null);
  const speakingRef = useRef(false);
  const setSpeaking = (value: boolean) => {
    if (speakingRef.current === value) return;
    speakingRef.current = value;
    setSpeakingState(value);
    onSpeakingChange?.(value);
  };
  const stopSpeaking = () => {
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
    if (waitingTimerRef.current !== null) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    if (waitingAudioRef.current) {
      waitingAudioRef.current.pause();
      waitingAudioRef.current = null;
    }
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      voiceAudioRef.current = null;
    }
    setVoiceLoading(false);
    setSpeaking(false);
  };
  const stopSelfRef = useRef(() => {});
  stopSelfRef.current = stopSpeaking;
  // Identidade estável: claim/release comparam a função registrada;
  // se ela mudasse a cada render, o release do desmontar nunca
  // casaria e outra voz chamaria o parar de um componente que saiu.
  const stopSelf = useCallback(() => stopSelfRef.current(), []);
  useEffect(
    () => () => {
      voiceAbortRef.current?.abort();
      if (waitingTimerRef.current !== null) {
        window.clearTimeout(waitingTimerRef.current);
      }
      waitingAudioRef.current?.pause();
      waitingAudioRef.current = null;
      // Limpa a referência antes de pausar: a rejeição do play()
      // pendente vira cancelamento, não fallback depois de sair.
      const audio = voiceAudioRef.current;
      voiceAudioRef.current = null;
      audio?.pause();
      releaseBinoVoice(stopSelf);
      if (speakingRef.current) onSpeakingChange?.(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // Minha voz não carregou: aviso honesto e o texto continua na
  // tela. Voz genérica do celular NUNCA fala no meu lugar — com
  // sinal fraco ela entrava e quebrava a experiência (Daniel,
  // 2026-12-16). Tocar de novo tenta outra vez, com cache e retry.
  const voiceFailed = (error_?: unknown) => {
    setSpeaking(false);
    // Limite da voz não é sinal: avisa o motivo real e não manda
    // tocar de novo à toa (o servidor já tentou o modelo reserva).
    if (
      error_ instanceof BinoChatError &&
      error_.reasonCode === "voz_limite"
    ) {
      setVoiceNotice(
        "Minha voz bateu no limite de uso agora. Lê aqui no texto — quando liberar, eu volto a falar.",
      );
      return;
    }
    if (
      error_ instanceof BinoChatError &&
      error_.reasonCode === "limite_voz"
    ) {
      setVoiceNotice("Já falei bastante hoje. Amanhã eu volto a falar.");
      return;
    }
    setVoiceNotice(
      "Minha voz não carregou com esse sinal. Lê aqui no texto e toca de novo que eu tento outra vez.",
    );
  };
  // Fila de reprodução com dono único: um áudio por vez, nunca
  // sobreposição. O texto de espera aparece na hora do clique; a
  // frase falada de espera só entra se a voz demorar ~1s — voz
  // rápida não precisa de "peraí" falado. Quando a voz de verdade
  // chega, ela corta a espera na hora e toca: esperar a frase
  // inteira (ou fade) atrasaria a resposta que ele pediu.
  const WAITING_VOICE_DELAY_MS = 1000;
  const playWaitingVoice = () => {
    primeBinoPxBeep();
    waitingTimerRef.current = window.setTimeout(() => {
      waitingTimerRef.current = null;
      try {
        const waiting = new Audio(nextBinoVozEspera());
        waitingAudioRef.current = waiting;
        void waiting.play().catch(() => undefined);
      } catch {
        // Espera é enfeite: se não tocar, o carregamento segue igual.
      }
    }, WAITING_VOICE_DELAY_MS);
  };
  const stopWaitingVoice = (): void => {
    if (waitingTimerRef.current !== null) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    const waiting = waitingAudioRef.current;
    waitingAudioRef.current = null;
    waiting?.pause();
  };
  // Ouvir: minha voz de verdade (Gemini). Já tenho o áudio guardado
  // nesta sessão? Toca ele. Carregando: espera na minha voz. Sem
  // sinal ou voz falhou: aviso honesto, nunca voz estranha.
  const toggleSpeak = async () => {
    if (speaking || voiceLoading) {
      stopSpeaking();
      return;
    }
    setVoiceNotice(null);
    claimBinoVoice(stopSelf);
    if (message.voiceAudioUrl) {
      const audio = new Audio(message.voiceAudioUrl);
      voiceAudioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => {
        if (voiceAudioRef.current !== audio) return;
        setSpeaking(false);
        voiceFailed();
      };
      setSpeaking(true);
      try {
        await audio.play();
      } catch {
        // Parar/desmontar rejeita o play(): cancelamento não é falha,
        // não avisa erro depois que ele mandou parar.
        if (voiceAudioRef.current !== audio) return;
        setSpeaking(false);
        voiceFailed();
      }
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      voiceFailed();
      return;
    }
    const controller = new AbortController();
    voiceAbortRef.current = controller;
    setVoiceLoading(true);
    playWaitingVoice();
    let audio: HTMLAudioElement | null = null;
    try {
      const voice = await callBinoVoice(
        stripBinoMarkdown(message.text),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      stopWaitingVoice();
      if (controller.signal.aborted) return;
      audio = new Audio(voice.dataUrl);
      voiceAudioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => {
        if (voiceAudioRef.current !== audio) return;
        setSpeaking(false);
        voiceFailed();
      };
      setSpeaking(true);
      setVoiceLoading(false);
      await audio.play();
    } catch (error_) {
      // Parar/desmontar durante o play() rejeita a promessa e limpa a
      // referência: cancelamento não é falha, não avisa erro depois
      // que ele mandou parar (mesma guarda do áudio já guardado).
      if (audio && voiceAudioRef.current !== audio) return;
      if (!controller.signal.aborted) {
        stopWaitingVoice();
        voiceFailed(error_);
      }
    } finally {
      // Só limpa se ainda é esta geração: parar e ouvir de novo rápido
      // não pode apagar o "gerando" da geração nova.
      if (voiceAbortRef.current === controller) {
        voiceAbortRef.current = null;
        setVoiceLoading(false);
      }
    }
  };
  return { speaking, voiceLoading, voiceNotice, toggleSpeak };
}
