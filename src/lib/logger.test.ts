import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "./logger";

describe("logger", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(["debug", "info", "warn", "error"] as const)(
    "repassa os argumentos para console.%s sem alterar nada",
    (method) => {
      const spy = vi.spyOn(console, method).mockImplementation(() => undefined);
      const error = new Error("falha de teste");

      logger[method]("mensagem", 42, error);

      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith("mensagem", 42, error);
    },
  );
});
