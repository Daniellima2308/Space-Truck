// Sem Web Locks, a exclusão mútua vale apenas para esta instância do aplicativo.
const accountTails = new Map<string, Promise<void>>();

export async function runOfflineSyncExclusive(
  userId: string,
  work: () => Promise<void>,
): Promise<void> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (locks) {
    await locks.request(
      `space-truck:offline-sync:${encodeURIComponent(userId)}`,
      work,
    );
    return;
  }

  const previous = accountTails.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(work);
  accountTails.set(userId, next);
  try {
    await next;
  } finally {
    if (accountTails.get(userId) === next) accountTails.delete(userId);
  }
}
