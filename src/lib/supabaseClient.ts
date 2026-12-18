import { supabase } from "@/integrations/supabase/client";

function getEdgeErrorMessage(error: unknown): string {
  if (!error) return "erro desconhecido";

  if (typeof error === "string") return error;

  if (error instanceof Error) return error.message;

  if (typeof error === "object") {
    const maybeMessage = (error as { message?: unknown }).message;
    const maybeError = (error as { error?: unknown }).error;

    if (typeof maybeMessage === "string" && maybeMessage.length > 0)
      return maybeMessage;
    if (typeof maybeError === "string" && maybeError.length > 0)
      return maybeError;
  }

  return JSON.stringify(error);
}

// O supabase-js lança FunctionsHttpError com a Response original em
// `context` quando a Edge Function responde non-2xx. O status (ex.: 429 da
// quota) precisa viajar na mensagem, senão o chamador não consegue
// distinguir "limite estourado" de "erro genérico".
function getFunctionsHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  if ((error as { name?: unknown }).name !== "FunctionsHttpError") {
    return null;
  }

  const context = (error as { context?: unknown }).context;
  if (!context || typeof context !== "object") return null;

  const status = (context as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

// O corpo da resposta non-2xx traz o detalhe útil (ex.: a mensagem de
// quota com o limite real, "100 por dia"). Sem ler o corpo, o chamador só
// vê o erro genérico do supabase-js e o detalhe se perde.
async function getFunctionsHttpBodyDetail(
  error: unknown,
): Promise<string | null> {
  if (!error || typeof error !== "object") return null;
  const context = (error as { context?: unknown }).context;
  if (!context || typeof context !== "object") return null;

  const response = context as {
    clone?: () => { text: () => Promise<string> };
    text?: () => Promise<string>;
  };
  try {
    const readable =
      typeof response.clone === "function" ? response.clone() : response;
    if (typeof readable.text !== "function") return null;
    const raw = (await readable.text()).trim();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as {
        error?: unknown;
        message?: unknown;
      };
      const detail =
        typeof parsed.error === "string"
          ? parsed.error
          : typeof parsed.message === "string"
            ? parsed.message
            : null;
      return detail && detail.length > 0 ? detail : null;
    } catch {
      return raw;
    }
  } catch {
    return null;
  }
}

export async function invokeEdgeFunction<T = unknown>(
  functionName: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await supabase.functions.invoke(functionName, {
    body,
  });

  if (error) {
    const httpStatus = getFunctionsHttpStatus(error);
    const bodyDetail = await getFunctionsHttpBodyDetail(error);
    const base =
      httpStatus === null
        ? getEdgeErrorMessage(error)
        : `HTTP ${httpStatus} (${getEdgeErrorMessage(error)})`;
    const detail = bodyDetail ? `${base} — ${bodyDetail}` : base;
    throw new Error(`Falha ao acessar ${functionName}: ${detail}`);
  }

  return data as T;
}
