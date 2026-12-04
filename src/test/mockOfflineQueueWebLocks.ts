// O jsdom não fornece Web Locks. Este substituto serializa solicitações com o mesmo nome.
export function mockOfflineQueueWebLocks(): void {
  const pending = new Map<string, Promise<unknown>>();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request(name: string, work: () => unknown) {
        const next = (pending.get(name) ?? Promise.resolve()).catch(() => undefined).then(work);
        pending.set(name, next);
        return next;
      },
    },
  });
}
