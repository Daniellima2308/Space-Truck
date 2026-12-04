// Sem uma trava compartilhada, não envie operações que outra aba pode estar repetindo.
export async function runOfflineSyncExclusive(
  userId: string,
  work: () => Promise<void>,
): Promise<void> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) {
    throw new Error("Este navegador não oferece uma trava segura para sincronização offline.");
  }
  await locks.request(
    `space-truck:offline-sync:${encodeURIComponent(userId)}`,
    work,
  );
}
