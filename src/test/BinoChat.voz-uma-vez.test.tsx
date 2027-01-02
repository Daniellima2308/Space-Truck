// Testes do chat do Bino — voz do Bino: uma por vez (quebra de BinoChat.test.tsx
// por responsabilidade, quality/max-lines=350).
import "./binoChatTestSetup";
import { BinoAudioBubble } from "@/components/BinoChat";
import {
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

describe("voz do Bino: uma por vez", () => {


  it("começar outro player pausa o que tá tocando", () => {
    const pauseSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => undefined);
    const playSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    try {
      render(
        <>
          <BinoAudioBubble src="a.wav" durationSeconds={3} transcript="um" voiceLabel="Minha voz" />
          <BinoAudioBubble src="b.wav" durationSeconds={3} transcript="dois" voiceLabel="Minha voz" />
        </>,
      );
      const buttons = screen.getAllByRole("button", { name: "Ouvir o áudio" });
      fireEvent.click(buttons[0]);
      expect(playSpy).toHaveBeenCalledTimes(1);
      fireEvent.click(buttons[1]);
      expect(pauseSpy).toHaveBeenCalledTimes(1);
      expect(playSpy).toHaveBeenCalledTimes(2);
    } finally {
      pauseSpy.mockRestore();
      playSpy.mockRestore();
    }
  });
});
