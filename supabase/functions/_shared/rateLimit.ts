// Limite de uso (quota) provisório das Edge Functions que chamam APIs externas
// pagas por chamada (TomTom em `calculate-route`, TollGuru em `calculate-toll`,
// Resend em `send-contact-email`).
//
// Por que existe: o `verify_jwt = true` do `supabase/config.toml` valida a
// assinatura do JWT, mas a anon key pública TAMBÉM é um JWT válido (role
// `anon`). Ou seja, qualquer pessoa com a anon key — que é pública e vai
// embutida no app — consegue chamar essas funções direto, sem login, e cada
// chamada custa TomTom/TollGuru. Sem limite, um abuso esgota a cota das APIs
// externas e a conta.
//
// Como funciona: cada chamada autenticada consome 1 do balde diário daquele
// usuário naquela função; chamadas só com a anon key (sem usuário real)
// consomem 1 de um balde compartilhado bem mais restrito. O contador vive na
// tabela `public.edge_function_rate_limits` e é incrementado de forma atômica
// pela RPC `public.check_edge_function_rate_limit` (ver migrations
// `20261210230000_edge_function_rate_limit.sql` e
// `20261218014500_fix_edge_function_rate_limit_auth.sql`). A RPC deriva o
// balde da sessão (`auth.uid()` ou o sentinela anônimo), sem confiar no
// `p_user_id` enviado, e aplica no banco os mesmos tetos das constantes
// abaixo — assim ninguém infla o contador de outro usuário nem pede um
// `p_limit` gigante direto via PostgREST.
//
// Valores provisórios e generosos — um caminhoneiro planeja poucas rotas por
// dia, e cada chamada de `calculate-route` pode custar até 3 transações
// TomTom (2 geocodificações + 1 roteamento). Daniel pode (e deve) ajustar
// estes números quando tiver dados reais de uso: reduzir basta mudar as
// constantes abaixo e fazer deploy das funções; aumentar acima dos tetos
// atuais exige atualizar também a RPC numa migration nova.
//
// Segurança: se a checagem falhar por qualquer motivo (banco fora, migration
// ainda não aplicada, rede), o fluxo NÃO trava — a chamada é liberada
// (fail-open) e o erro vai para o log. O limite nunca pode quebrar o app.

/**
 * Limite diário por usuário autenticado, por função.
 * Valor provisório e generoso — ajustar conforme o uso real (ver topo).
 */
export const DAILY_LIMIT_PER_USER_PER_FUNCTION = 100;

/**
 * Limite diário do balde compartilhado das chamadas sem usuário real
 * (só com a anon key). Bem mais restrito que o limite por usuário, porque
 * um único balde serve para todo mundo sem login — um abuso aqui não pode
 * custar caro, e o app sempre chama com usuário autenticado.
 */
export const DAILY_LIMIT_ANONYMOUS_PER_FUNCTION = 20;

/** Atendimento: cada chamada vira e-mail; teto menor protege a cota Resend. */
export const DAILY_LIMIT_SUPPORT_PER_USER = 10;

/** Chave do balde compartilhado anônimo (não é um usuário real). */
export const ANONYMOUS_BUCKET_USER_ID =
  "00000000-0000-0000-0000-000000000000";

export const EDGE_FUNCTION_RATE_LIMIT_RPC =
  "check_edge_function_rate_limit";

export interface RateLimitRpcArgs {
  p_function_name: string;
  p_user_id: string;
  p_limit: number;
}

export interface RateLimitRpcClient {
  rpc: (
    fn: string,
    args: RateLimitRpcArgs,
  ) => Promise<{
    data: unknown;
    error: { message: string } | null;
  }>;
}

export interface RateLimitBucket {
  bucketUserId: string;
  limit: number;
}

export function resolveRateLimitBucket(
  userId: string | null | undefined,
  dailyLimit?: number,
): RateLimitBucket {
  if (userId) {
    return {
      bucketUserId: userId,
      limit: dailyLimit ?? DAILY_LIMIT_PER_USER_PER_FUNCTION,
    };
  }

  return {
    bucketUserId: ANONYMOUS_BUCKET_USER_ID,
    limit: DAILY_LIMIT_ANONYMOUS_PER_FUNCTION,
  };
}

export function buildRateLimitMessage(
  functionName: string,
  limit: number,
): string {
  const label =
    functionName === "calculate-toll"
      ? "cálculo de pedágio"
      : functionName === "send-contact-email"
      ? "mensagens de atendimento"
      : "cálculo de rota";
  // O contador usa CURRENT_DATE do banco (UTC): o dia vira à meia-noite
  // UTC, ou seja, 21h no horário de Brasília — não "amanhã à meia-noite"
  // pra quem está no Brasil.
  return (
    `Você atingiu o limite diário de ${label} ` +
    `(${limit} por dia). O limite zera às 21h (horário de Brasília).`
  );
}

export interface RateLimitCheck {
  allowed: boolean;
  currentCount: number | null;
  limit: number;
  userId: string | null;
}

export function parseRateLimitRpcResult(
  data: unknown,
): { allowed: boolean; currentCount: number; limit: number } | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;

  const record = row as Record<string, unknown>;
  if (
    typeof record.allowed !== "boolean" ||
    typeof record.current_count !== "number" ||
    typeof record.limit_value !== "number"
  ) {
    return null;
  }

  return {
    allowed: record.allowed,
    currentCount: record.current_count,
    limit: record.limit_value,
  };
}

export async function checkEdgeFunctionRateLimit(
  rpcClient: RateLimitRpcClient,
  functionName: string,
  userId: string | null | undefined,
  dailyLimit?: number,
): Promise<RateLimitCheck> {
  const bucket = resolveRateLimitBucket(userId, dailyLimit);

  try {
    const { data, error } = await rpcClient.rpc(
      EDGE_FUNCTION_RATE_LIMIT_RPC,
      {
        p_function_name: functionName,
        p_user_id: bucket.bucketUserId,
        p_limit: bucket.limit,
      },
    );

    if (error) {
      console.error("[rate-limit] rpc_error", { functionName, error });
      return {
        allowed: true,
        currentCount: null,
        limit: bucket.limit,
        userId: userId ?? null,
      };
    }

    const parsed = parseRateLimitRpcResult(data);
    if (!parsed) {
      console.error("[rate-limit] rpc_unexpected_result", {
        functionName,
        data,
      });
      return {
        allowed: true,
        currentCount: null,
        limit: bucket.limit,
        userId: userId ?? null,
      };
    }

    return {
      allowed: parsed.allowed,
      currentCount: parsed.currentCount,
      limit: parsed.limit,
      userId: userId ?? null,
    };
  } catch (error) {
    // Fail-open de propósito (ver comentário no topo do arquivo).
    console.error("[rate-limit] check_failed_open", { functionName, error });
    return {
      allowed: true,
      currentCount: null,
      limit: bucket.limit,
      userId: userId ?? null,
    };
  }
}

export interface RateLimitAuthClient extends RateLimitRpcClient {
  getUserId: () => Promise<string | null>;
}

export type RateLimitClientFactory = (
  supabaseUrl: string,
  supabaseAnonKey: string,
  authHeader: string | null,
) => RateLimitAuthClient;

export interface EnforceRateLimitOptions {
  request: Request;
  functionName: string;
  supabaseUrl: string | undefined;
  supabaseAnonKey: string | undefined;
  createClient: RateLimitClientFactory;
  buildExceededResponse: (message: string) => Response;
  dailyLimit?: number;
}

/**
 * Orquestra a quota de uma Edge Function: identifica o usuário (ou cai no
 * balde anônimo), consulta a RPC e, se estourou, devolve a resposta 429.
 * Devolve `null` quando a chamada pode seguir — incluindo fail-open quando
 * faltam variáveis de ambiente ou a checagem falha.
 *
 * A criação do cliente Supabase fica por conta de quem chama (a Edge
 * Function importa o `createClient` do jsr); este módulo continua sem
 * nenhuma dependência do Deno para poder ser testado no Vitest.
 */
export async function enforceEdgeFunctionRateLimit(
  options: EnforceRateLimitOptions,
): Promise<Response | null> {
  const { request, functionName, supabaseUrl, supabaseAnonKey } = options;

  if (!supabaseUrl || !supabaseAnonKey) {
    console.error(`[${functionName}] rate_limit_env_missing`);
    return null;
  }

  const authHeader = request.headers.get("Authorization");
  const client = options.createClient(
    supabaseUrl,
    supabaseAnonKey,
    authHeader,
  );

  let userId: string | null = null;
  try {
    userId = await client.getUserId();
  } catch (error) {
    // Sem usuário identificável a chamada cai no balde compartilhado
    // anônimo (bem mais restrito); nunca trava o fluxo por aqui.
    console.error(`[${functionName}] rate_limit_get_user_failed`, { error });
  }

  const check = await checkEdgeFunctionRateLimit(
    client,
    functionName,
    userId,
    options.dailyLimit,
  );
  if (check.allowed) return null;

  return options.buildExceededResponse(
    buildRateLimitMessage(functionName, check.limit),
  );
}
