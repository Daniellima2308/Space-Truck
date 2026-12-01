import { describe, expect, it } from "vitest";
import { runOfflineSyncExclusive } from "@/lib/offlineSyncLock";

describe("exclusão mútua da sincronização offline", () => {
  it("aguarda a tentativa anterior da mesma conta sem descartar a próxima", async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const entered = new Promise<void>(resolve => { started = resolve; });
    const calls: string[] = [];

    const first = runOfflineSyncExclusive("account-a", async () => {
      calls.push("primeira");
      started();
      await gate;
      calls.push("terminou");
    });
    await entered;
    const next = runOfflineSyncExclusive("account-a", async () => {
      calls.push("segunda");
    });
    const other = runOfflineSyncExclusive("account-b", async () => {
      calls.push("outra conta");
    });
    try {
      await other;
      expect(calls).toEqual(["primeira", "outra conta"]);
    } finally {
      release();
      await Promise.all([first, next, other]);
    }
    expect(calls).toEqual(["primeira", "outra conta", "terminou", "segunda"]);
  });

  it("libera a próxima tentativa mesmo após uma falha", async () => {
    const first = runOfflineSyncExclusive("account-error", async () => {
      throw new Error("falha");
    });
    const rejected = expect(first).rejects.toThrow("falha");
    let resumed = false;
    const next = runOfflineSyncExclusive("account-error", async () => {
      resumed = true;
    });
    await rejected;
    await next;
    expect(resumed).toBe(true);
  });
});
