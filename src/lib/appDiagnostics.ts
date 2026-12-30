import { metrics, type Meter } from "@opentelemetry/api";
import { OFFLINE_QUEUE_ENQUEUED_EVENT } from "./offlineStorageKeys";

// Apenas agregados desta execução. Nunca recebe requisições, mensagens de erro ou IDs.
const counts = {
  confirmed: 0,
  unconfirmed: 0,
  queueChanged: 0,
  offline: 0,
  runtimeError: 0,
  rejectedPromise: 0,
  chunkError: 0,
};
type Signal = keyof typeof counts;
let totalWriteMs = 0;

export function diagnosticSnapshot() {
  return { ...counts, totalWriteMs };
}

function instruments(meter: Meter) {
  return {
    counter: meter.createCounter("app.events"),
    duration: meter.createHistogram("app.write.duration", { unit: "ms" }),
  };
}

const byMeter = new WeakMap<Meter, ReturnType<typeof instruments>>();

function record(signal: Signal, durationMs?: number) {
  counts[signal]++;
  if (durationMs !== undefined) totalWriteMs += durationMs;
  try {
    // A API é inativa sem um MeterProvider. Nenhum exportador é configurado no cliente.
    const meter = metrics.getMeter("space-truck.app");
    let tools = byMeter.get(meter);
    if (!tools) {
      tools = instruments(meter);
      byMeter.set(meter, tools);
    }
    tools.counter.add(1, { signal });
    if (durationMs !== undefined) {
      tools.duration.record(durationMs, { signal });
    }
  } catch {
    // Um diagnóstico indisponível não deve mudar o resultado da operação.
  }
}

export function startWriteMeasurement() {
  const start = performance.now();
  return (confirmed: boolean) => {
    const elapsed = Math.max(0, Math.round(performance.now() - start));
    record(confirmed ? "confirmed" : "unconfirmed", elapsed);
  };
}

export function observeApp(target: Window) {
  const events = [
    [OFFLINE_QUEUE_ENQUEUED_EVENT, "queueChanged"],
    ["offline", "offline"],
    ["error", "runtimeError"],
    ["unhandledrejection", "rejectedPromise"],
    ["vite:preloadError", "chunkError"],
  ] as const;
  const cleanup = events.map(([name, signal]) => {
    const listener = () => record(signal);
    target.addEventListener(name, listener);
    return () => target.removeEventListener(name, listener);
  });
  return () => cleanup.forEach(remove => remove());
}
