import type { BinoDb } from "../../supabase/functions/_shared/bino/conversation";

// Banco falso e ids compartilhados dos testes do serviço de conversa do
// Bino (burndown max-lines).
export const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
export const CONVERSATION_ID = "223e4567-e89b-42d3-a456-426614174001";

interface RecordedCall {
  table?: string;
  operation: string;
  values?: Record<string, unknown>;
  filters: Array<[string, unknown]>;
  orders: Array<[string, boolean]>;
  rpc?: string;
  params?: Record<string, unknown>;
}

// Banco falso mínimo: registra as chamadas e devolve respostas por tabela,
// sem rede. O objetivo é provar o contrato da camada de serviço.
export function fakeDb(responses: Record<string, unknown[]> = {}) {
  const calls: RecordedCall[] = [];
  const queues = new Map(
    Object.entries(responses).map(([key, value]) => [key, [...value]]),
  );
  const next = (key: string) => queues.get(key)?.shift() ?? null;

  const db = {
    from(table: string) {
      const call: RecordedCall = { table, operation: "select", filters: [], orders: [] };
      calls.push(call);
      const query: Record<string, unknown> = {};
      const chain = () => query;
      query.select = chain;
      query.insert = (values: Record<string, unknown>) => {
        call.operation = "insert";
        call.values = values;
        return query;
      };
      query.update = (values: Record<string, unknown>) => {
        call.operation = "update";
        call.values = values;
        return query;
      };
      query.eq = (column: string, value: unknown) => {
        call.filters.push([column, value]);
        return query;
      };
      query.gt = (column: string, value: unknown) => {
        call.filters.push([`gt:${column}`, value]);
        return query;
      };
      query.lte = (column: string, value: unknown) => {
        call.filters.push([`lte:${column}`, value]);
        return query;
      };
      query.order = (column: string, options: { ascending: boolean }) => {
        call.orders.push([column, options.ascending]);
        return query;
      };
      query.limit = chain;
      const respond = () => {
        const value = next(table) as { __error?: string } | null;
        if (value && typeof value === "object" && "__error" in value) {
          return { data: null, error: { message: value.__error } };
        }
        return { data: value, error: null };
      };
      query.maybeSingle = () => Promise.resolve(respond());
      query.single = () => Promise.resolve(respond());
      let pending: Promise<unknown> | null = null;
      Object.defineProperty(query, "then", {
        value: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
          pending ??= Promise.resolve(respond());
          return pending.then(resolve, reject);
        },
      });
      return query;
    },
    rpc(name: string, params: Record<string, unknown>) {
      calls.push({ operation: "rpc", rpc: name, params, filters: [], orders: [] });
      const value = next(`rpc:${name}`) as { __error?: string } | null;
      if (value && typeof value === "object" && "__error" in value) {
        return Promise.resolve({ data: null, error: { message: value.__error } });
      }
      return Promise.resolve({ data: value, error: null });
    },
    storage: {
      from(bucket: string) {
        return {
          upload(
            path: string,
            bytes: Uint8Array,
            options: Record<string, unknown>,
          ) {
            calls.push({
              operation: "storage.upload",
              table: bucket,
              values: { path, size: bytes.length, ...options },
              filters: [],
              orders: [],
            });
            const value = next(`storage:${bucket}`) as
              | { __error?: string }
              | null;
            if (value && typeof value === "object" && "__error" in value) {
              return Promise.resolve({ data: null, error: { message: value.__error } });
            }
            return Promise.resolve({ data: { path }, error: null });
          },
          remove(paths: string[]) {
            calls.push({
              operation: "storage.remove",
              table: bucket,
              values: { paths },
              filters: [],
              orders: [],
            });
            const value = next(`storage-remove:${bucket}`) as
              | { __error?: string }
              | null;
            if (value && typeof value === "object" && "__error" in value) {
              return Promise.resolve({ data: null, error: { message: value.__error } });
            }
            return Promise.resolve({ data: paths, error: null });
          },
        };
      },
    },
  };
  return { db: db as unknown as BinoDb, calls };
}
