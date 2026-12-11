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

export async function invokeEdgeFunction<T = unknown>(
  functionName: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await supabase.functions.invoke(functionName, {
    body,
  });

  if (error) {
    const httpStatus = getFunctionsHttpStatus(error);
    const detail =
      httpStatus === null
        ? getEdgeErrorMessage(error)
        : `HTTP ${httpStatus} (${getEdgeErrorMessage(error)})`;
    throw new Error(`Falha ao acessar ${functionName}: ${detail}`);
  }

  return data as T;
}
