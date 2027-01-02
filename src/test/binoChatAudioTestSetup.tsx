// Helpers da gravação de áudio nos testes do Bino: gravador e leitor
// falsos e atalhos de abertura. Extraídos de BinoChat.test.tsx na
// quebra por responsabilidade (quality/max-lines=350).
import "./binoChatTestSetup";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { BINO_GREETING_FIRST } from "@/lib/binoChat";
import { vi } from "vitest";
import { BinoChat } from "@/components/BinoChat";
import {

} from "./binoChatTestSetup";

export class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  state = "inactive";
  mimeType = "";
  constructor(public stream: MediaStream) {
    FakeMediaRecorder.instances.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.onstop?.();
  }
}

export class FakeFileReader {
  result: string | ArrayBuffer | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  readAsDataURL() {
    this.result = "data:audio/webm;base64,AAAA";
    this.onload?.();
  }
}

export const originalMediaRecorder = window.MediaRecorder;

export const originalFileReader = window.FileReader;

export const originalCreateObjectURL = URL.createObjectURL;

export const originalRevokeObjectURL = URL.revokeObjectURL;

export const setupAudio = (
  getUserMedia: ReturnType<typeof vi.fn>,
  options: { audioContextState?: string; analyserValue?: number } = {},
) => {
  FakeMediaRecorder.instances = [];
  Object.defineProperty(window, "MediaRecorder", {
    configurable: true,
    value: FakeMediaRecorder,
  });
  Object.defineProperty(window, "FileReader", {
    configurable: true,
    value: FakeFileReader,
  });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia },
  });
  const audioContexts: Array<{
    state: string;
    onstatechange: (() => void) | null;
    resume: ReturnType<typeof vi.fn>;
  }> = [];
  class FakeAudioContext {
    state = options.audioContextState ?? "running";
    onstatechange: (() => void) | null = null;
    resume = vi.fn(() => Promise.resolve());
    constructor() {
      audioContexts.push(this);
    }
    createMediaStreamSource() { return { connect: vi.fn() }; }
    createAnalyser() {
      return {
        fftSize: 0, frequencyBinCount: 128,
        getByteTimeDomainData: (data: Uint8Array) =>
          data.fill(options.analyserValue ?? 200),
      };
    }
    close() { return Promise.resolve(); }
  }
  Object.defineProperty(window, "AudioContext", {
    configurable: true, value: FakeAudioContext,
  });
  return { audioContexts };
};

export const openChat = () => {
  render(<BinoChat />);
  fireEvent.click(screen.getByRole("button", { name: /Abrir o chat do Bino/i }));
};

export const startFakeRecording = async () => {
  fireEvent.click(screen.getByTestId("bino-chat-mic"));
  await screen.findByTestId("bino-chat-recording");
  // A gravação bruta vai ao Gemini antes de qualquer limpeza:
  // a tela avisa para não falar dado sensível no áudio.
  expect(
    screen.getByText("Evite falar dados pessoais, o seu áudio vai pro Google transcrever."),
  ).toBeInTheDocument();
  return FakeMediaRecorder.instances[0];
};

export const swipeSideToComposer = () => {
  const btn = screen.getByTestId("bino-chat-button");
  fireEvent(btn, new MouseEvent("pointerdown", { bubbles: true, clientX: 300, clientY: 600 }));
  fireEvent(btn, new MouseEvent("pointermove", { bubbles: true, clientX: 230, clientY: 602 }));
  fireEvent(btn, new MouseEvent("pointerup", { bubbles: true, clientX: 215, clientY: 602 }));
};

// MouseEvent com pointerId: jsdom não tem PointerEvent com
// clientX, e sem pointerId o filtro de dedo não é exercitado.
export const pointerEvent = (type: string, clientX: number, pointerId = 11, clientY = 600) => {
  const event = new MouseEvent(type, { bubbles: true, clientX, clientY });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  return event;
};

// Leitura do arquivo controlada pelo teste: o "Parar e enviar"
// acontece, mas o base64 só fica pronto quando o teste libera.
export class DeferredFileReader {
  static instance: DeferredFileReader | null = null;
  result: string | ArrayBuffer | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  readAsDataURL() {
    DeferredFileReader.instance = this;
  }
  release() {
    this.result = "data:audio/webm;base64,AAAA";
    this.onload?.();
  }
}

export const setupDeferredReader = () => {
  DeferredFileReader.instance = null;
  Object.defineProperty(window, "FileReader", {
    configurable: true,
    value: DeferredFileReader,
  });
};

export const seedChatForAudio = () => {
  localStorage.setItem(
    "bino-chats:v1:conta-a",
    JSON.stringify([
      {
        id: "chat-1",
        title: "Tem blitz na BR-101?",
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:01:00.000Z",
        messages: [
          { id: "m0", role: "bino", text: BINO_GREETING_FIRST, createdAt: "2026-12-11T00:00:00.000Z" },
          { id: "m1", role: "user", text: "Tem blitz na BR-101?", createdAt: "2026-12-11T00:01:00.000Z" },
        ],
      },
    ]),
  );
};

export const recordAndStop = async (index: number) => {
  fireEvent.click(screen.getByTestId("bino-chat-mic"));
  await screen.findByTestId("bino-chat-recording");
  const recorder = FakeMediaRecorder.instances[index];
  act(() => {
    recorder.ondataavailable?.({ data: new Blob(["oi"], { type: "audio/webm" }) });
  });
  fireEvent.click(screen.getByRole("button", { name: /Parar e enviar/i }));
};
