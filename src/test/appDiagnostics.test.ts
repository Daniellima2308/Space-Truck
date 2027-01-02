import { afterEach, expect, it, vi } from "vitest";
import { metrics, type Meter } from "@opentelemetry/api";
import { diagnosticSnapshot, observeApp } from "@/lib/appDiagnostics";
import { confirmOperationalWrite, OPERATION_UNCONFIRMED } from "@/lib/operationalFeedback";
import { OFFLINE_QUEUE_ENQUEUED_EVENT } from "@/lib/offlineStorageKeys";

afterEach(() => { vi.restoreAllMocks(); });

function capture() {
  const add = vi.fn();
  const record = vi.fn();
  vi.spyOn(metrics, "getMeter").mockReturnValue({
    createCounter: () => ({ add }),
    createHistogram: () => ({ record }),
  } as unknown as Meter);
  return { add, record };
}

it("mede confirmações e falhas sem transmitir os objetos da requisição", async () => {
  const { add, record } = capture();
  const before = diagnosticSnapshot();
  const clock = vi.spyOn(performance, "now");
  clock.mockReturnValueOnce(120).mockReturnValueOnce(157);
  await confirmOperationalWrite(Promise.resolve({ data: [{ id: "privado" }], error: null }));
  clock.mockReturnValueOnce(200).mockReturnValueOnce(213);
  await expect(confirmOperationalWrite(Promise.reject(new Error("privado")))).rejects.toThrow(OPERATION_UNCONFIRMED);
  clock.mockReturnValueOnce(270).mockReturnValueOnce(275);
  await expect(confirmOperationalWrite(Promise.resolve({ data: [], error: null }))).rejects.toThrow(OPERATION_UNCONFIRMED);
  const after = diagnosticSnapshot();
  expect(after.confirmed - before.confirmed).toBe(1);
  expect(after.unconfirmed - before.unconfirmed).toBe(2);
  expect(record.mock.calls).toEqual([
    [37, { signal: "confirmed" }],
    [13, { signal: "unconfirmed" }],
    [5, { signal: "unconfirmed" }],
  ]);
  expect(after.totalWriteMs - before.totalWriteMs).toBe(55);
  expect(JSON.stringify([record.mock.calls, add.mock.calls, after])).not.toContain("privado");
});

it("não altera o resultado da gravação se o provedor falhar", async () => {
  vi.spyOn(metrics, "getMeter").mockImplementation(() => { throw new Error("indisponível"); });
  await expect(confirmOperationalWrite(Promise.resolve({ data: [{}], error: null }))).resolves.toBeUndefined();
  await expect(confirmOperationalWrite(Promise.reject(new Error("rede")))).rejects.toThrow(OPERATION_UNCONFIRMED);
});

it("descarta o conteúdo dos eventos e permite remover todos os observadores", () => {
  const { add } = capture();
  const target = new EventTarget() as Window;
  const stop = observeApp(target);
  const names = [OFFLINE_QUEUE_ENQUEUED_EVENT, "offline", "error", "unhandledrejection", "vite:preloadError"];
  const send = () => names.forEach(name => target.dispatchEvent(new CustomEvent(name, { detail: "privado" })));
  send();
  stop();
  send();
  expect(add.mock.calls).toEqual(["queueChanged", "offline", "runtimeError", "rejectedPromise", "chunkError"]
    .map(signal => [1, { signal }]));
});
