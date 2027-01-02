// Testes do chat do Bino — voz do Bino: botão Ouvir (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import { BinoReplyActions } from "@/components/BinoChat";
import { BinoChatError } from "@/lib/binoChat";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

describe("voz do Bino: botão Ouvir", () => {
  const speak = vi.fn();

  const cancelSpeech = vi.fn();

  let audioInstances: FakeAudio[] = [];

  let playImpl: () => Promise<void> = () => Promise.resolve();

  class FakeAudio {
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    pause = vi.fn();
    play = vi.fn(() => playImpl());
    constructor(public src: string) {
      audioInstances.push(this);
    }
  }

  class UtteranceMock {
    lang = "";
    voice: unknown = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public text: string) {}
  }

  const renderActions = (
    extra: Record<string, unknown> = {},
    onSpeakingChange?: (speaking: boolean) => void,
  ) =>
    render(
      <BinoReplyActions
        message={{
          id: "m-voz",
          role: "bino",
          text: "Pode deixar, vou te ajudar com esse frete.",
          createdAt: new Date().toISOString(),
          ...extra,
        }}
        copied={false}
        redoDisabled={false}
        onCopy={() => undefined}
        onRate={() => undefined}
        onRegenerate={() => undefined}
        onSpeakingChange={onSpeakingChange}
      />,
    );

  beforeEach(() => {
    speak.mockReset();
    cancelSpeech.mockReset();
    audioInstances = [];
    playImpl = () => Promise.resolve();
    callBinoVoiceMock.mockReset();
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("SpeechSynthesisUtterance", UtteranceMock);
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak,
        cancel: cancelSpeech,
        getVoices: () => [{ lang: "pt-BR", name: "Voz BR" }],
      },
    });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("parar durante o play() da voz gerada não avisa erro nem usa voz estranha", async () => {
    let rejectPlay: (error: Error) => void = () => undefined;
    playImpl = () =>
      new Promise<void>((_resolve, reject) => {
        rejectPlay = reject;
      });
    callBinoVoiceMock.mockResolvedValue({
      dataUrl: "data:audio/wav;base64,AAAA",
      durationSeconds: 2,
    });
    renderActions();
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    // Voz chegou antes do limiar: a espera nem entrou, só o principal.
    expect(audioInstances).toHaveLength(1);

    // Ele mandou parar com o play() ainda pendente: a rejeição que
    // vem depois é cancelamento, não falha — sem aviso de erro.
    fireEvent.click(listen);
    expect(audioInstances[0].pause).toHaveBeenCalled();
    await act(async () => {
      rejectPlay(new Error("AbortError"));
    });
    expect(speak).not.toHaveBeenCalled();
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
  });

  it("play() da voz gerada rejeitando sozinho avisa honesto, sem voz estranha", async () => {
    playImpl = () => Promise.reject(new Error("NotAllowedError"));
    callBinoVoiceMock.mockResolvedValue({
      dataUrl: "data:audio/wav;base64,AAAA",
      durationSeconds: 2,
    });
    renderActions();
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
  });

  it("erro no áudio gerado avisa honesto, sem voz estranha", async () => {
    callBinoVoiceMock.mockResolvedValue({
      dataUrl: "data:audio/wav;base64,AAAA",
      durationSeconds: 2,
    });
    renderActions();
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    act(() => audioInstances[0].onerror?.());
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("parar durante a geração corta a espera e não toca a voz", async () => {
    let resolveVoice: (voice: { dataUrl: string; durationSeconds: number }) => void =
      () => undefined;
    callBinoVoiceMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveVoice = resolve;
        }),
    );
    renderActions();
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Gerando minha voz"),
    );
    fireEvent.click(listen);
    await act(async () => {
      resolveVoice({ dataUrl: "data:audio/wav;base64,AAAA", durationSeconds: 2 });
    });
    // Parou antes do limiar da espera: nenhum áudio tocou.
    expect(audioInstances).toHaveLength(0);
    expect(speak).not.toHaveBeenCalled();
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
  });

  it("fila da voz: espera só depois do limiar e sai antes do principal, sem sobrepor", async () => {
    vi.useFakeTimers();
    try {
      let resolveVoice: (voice: { dataUrl: string; durationSeconds: number }) => void =
        () => undefined;
      callBinoVoiceMock.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveVoice = resolve;
          }),
      );
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      renderActions();
      const listen = screen.getByTestId("bino-action-listen");
      // Encostar/focar aquece a voz uma vez só (trava de 1 min).
      fireEvent.pointerDown(listen);
      fireEvent.focus(listen);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      fireEvent.click(listen);
      // Texto de espera é imediato, antes de qualquer áudio.
      expect(screen.getByText("Tô carregando minha voz…")).toBeInTheDocument();
      // Antes de ~1s: nenhum áudio, espera falada ainda não entrou.
      await act(async () => {
        vi.advanceTimersByTime(900);
      });
      expect(audioInstances).toHaveLength(0);
      // Passou de ~1s com a voz ainda carregando: espera entra.
      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      expect(audioInstances).toHaveLength(1);
      expect(audioInstances[0].play).toHaveBeenCalled();
      // Voz chegou: corta a espera na hora e o principal toca já,
      // sem esperar frase/fade.
      await act(async () => {
        resolveVoice({ dataUrl: "data:audio/wav;base64,AAAA", durationSeconds: 2 });
      });
      expect(audioInstances[0].pause).toHaveBeenCalled();
      expect(
        screen.queryByText("Tô carregando minha voz…"),
      ).not.toBeInTheDocument();
      expect(audioInstances).toHaveLength(2);
      expect(audioInstances[1].play).toHaveBeenCalled();
      // Parar mata o principal também.
      fireEvent.click(listen);
      expect(audioInstances[1].pause).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("áudio já guardado toca direto e avisa falando/parou", async () => {
    const onSpeakingChange = vi.fn();
    renderActions(
      { voiceAudioUrl: "data:audio/wav;base64,AAAA", voiceDurationSeconds: 3 },
      onSpeakingChange,
    );
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    expect(callBinoVoiceMock).not.toHaveBeenCalled();
    act(() => audioInstances[0].onended?.());
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
    expect(onSpeakingChange.mock.calls).toEqual([[true], [false]]);
  });

  it("parar durante o play() do áudio guardado não avisa erro", async () => {
    let rejectPlay: (error: Error) => void = () => undefined;
    playImpl = () =>
      new Promise<void>((_resolve, reject) => {
        rejectPlay = reject;
      });
    renderActions({ voiceAudioUrl: "data:audio/wav;base64,AAAA" });
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    fireEvent.click(listen);
    await act(async () => {
      rejectPlay(new Error("AbortError"));
    });
    expect(speak).not.toHaveBeenCalled();
    expect(listen).toHaveAttribute("aria-label", "Ouvir resposta");
  });

  it("play() do áudio guardado rejeitando sozinho avisa honesto", async () => {
    playImpl = () => Promise.reject(new Error("NotAllowedError"));
    renderActions({ voiceAudioUrl: "data:audio/wav;base64,AAAA" });
    fireEvent.click(screen.getByTestId("bino-action-listen"));
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("erro no áudio guardado avisa honesto, sem voz estranha", async () => {
    renderActions({ voiceAudioUrl: "data:audio/wav;base64,AAAA" });
    const listen = screen.getByTestId("bino-action-listen");
    fireEvent.click(listen);
    await waitFor(() =>
      expect(listen).toHaveAttribute("aria-label", "Parar de ouvir"),
    );
    act(() => audioInstances[0].onerror?.());
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("Ouvir no limite da voz avisa o limite, sem culpar o sinal", async () => {
    callBinoVoiceMock.mockRejectedValue(
      new BinoChatError(
        "Minha voz bateu no limite de uso agora.",
        "voz_limite",
      ),
    );
    renderActions();
    fireEvent.click(screen.getByTestId("bino-action-listen"));
    expect(
      await screen.findByText(/bateu no limite de uso/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/não carregou com esse sinal/i),
    ).not.toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });
});
