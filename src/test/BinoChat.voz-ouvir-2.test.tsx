// Testes do chat do Bino — voz do Bino: botão Ouvir (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import {
  callBinoVoiceMock,
} from "./binoChatTestSetup";
import {
  BinoAudioBubble,
  BinoReplyActions,
} from "@/components/BinoChat";
import { BinoChatError } from "@/lib/binoChat";
import {
  fireEvent,
  render,
  screen,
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

  it("Ouvir com a cota do dia esgotada avisa sem culpar o sinal", async () => {
    callBinoVoiceMock.mockRejectedValue(
      new BinoChatError("Já falei bastante hoje.", "limite_voz"),
    );
    renderActions();
    fireEvent.click(screen.getByTestId("bino-action-listen"));
    expect(
      await screen.findByText(/Já falei bastante hoje/i),
    ).toBeInTheDocument();
    expect(speak).not.toHaveBeenCalled();
  });

  it("sem sinal, Ouvir avisa honesto sem pedir minha voz nem usar voz estranha", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderActions();
    fireEvent.click(screen.getByTestId("bino-action-listen"));
    expect(
      await screen.findByText(/Minha voz não carregou com esse sinal/i),
    ).toBeInTheDocument();
    expect(callBinoVoiceMock).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
  });

  it("player da bolha avisa tocando/pausado/terminou e desmontar tocando", () => {
    const pauseSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => undefined);
    const playSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    const onPlayingChange = vi.fn();
    const { unmount } = render(
      <BinoAudioBubble
        src="voz.wav"
        durationSeconds={3}
        transcript=""
        voiceLabel="Minha voz"
        onPlayingChange={onPlayingChange}
      />,
    );
    const audio = screen.getByTestId("bino-chat-audio");
    fireEvent.play(audio);
    fireEvent.pause(audio);
    fireEvent.play(audio);
    fireEvent.ended(audio);
    expect(onPlayingChange.mock.calls).toEqual([
      [true],
      [false],
      [true],
      [false],
    ]);
    // Tocando e desmontou: avisa pra o cabeçalho não travar falando.
    fireEvent.play(audio);
    unmount();
    expect(onPlayingChange).toHaveBeenLastCalledWith(false);
    expect(playSpy).not.toHaveBeenCalled();
    expect(pauseSpy).not.toHaveBeenCalled();
  });
});
