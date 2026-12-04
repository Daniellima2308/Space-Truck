const LOCK_DATABASE = "space-truck-offline-queue-lock";
const LOCK_STORE = "queue-writes";
const STORAGE_UNAVAILABLE = "Não foi possível proteger a fila offline neste navegador.";

function runWithIndexedDb(write: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error(STORAGE_UNAVAILABLE));
      return;
    }
    const open = indexedDB.open(LOCK_DATABASE, 1);
    let blocked = false;
    open.onblocked = () => {
      blocked = true;
      reject(new Error(STORAGE_UNAVAILABLE));
    };
    open.onerror = () => reject(open.error ?? new Error(STORAGE_UNAVAILABLE));
    open.onupgradeneeded = () => open.result.createObjectStore(LOCK_STORE);
    open.onsuccess = () => {
      const db = open.result;
      if (blocked) {
        db.close();
        return;
      }
      try {
        // A transação readwrite só começa quando a outra aba libera o mesmo store.
        // O callback é síncrono: não mantém a trava durante requisições de rede.
        const transaction = db.transaction(LOCK_STORE, "readwrite");
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error ?? new Error(STORAGE_UNAVAILABLE));
        };
        const ready = transaction.objectStore(LOCK_STORE).get("lock");
        ready.onsuccess = () => {
          try {
            write();
          } catch (error) {
            reject(error);
            transaction.abort();
          }
        };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}

export async function runOfflineQueueWriteExclusive(key: string, write: () => void): Promise<void> {
  if (navigator.locks) {
    await navigator.locks.request(`space-truck:offline-queue-write:${key}`, write);
  } else {
    await runWithIndexedDb(write);
  }
}
