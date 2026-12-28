// Provedores do cérebro do Bino.
// Gemini é o principal. As reservas só entram em erro transitório.

import {
  type BinoHistoryMessage,
  type BinoRole,
  SYSTEM_PROMPTS,
} from "./persona.ts";
import {
  BINO_WEB_SEARCH_TIMEOUT_MS,
  groundingSources,
  type WebSearchSource,
} from "./webSearch.ts";

export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";
// Modelo padrão do Groq. O ID inclui o prefixo "openai/" — é o ID que o
// Groq aceita; sem o prefixo a chamada falha com 404. O 20b é o padrão
// porque é o mais rápido e o mais barato; o 120b (DEFAULT_GROQ_MODEL_QUALITY)
// é a opção de mais qualidade, via BINO_GROQ_MODEL, se o 20b não der conta.
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
export const DEFAULT_GROQ_MODEL_QUALITY = "openai/gpt-oss-120b";
// Reserva 1 do OpenRouter: o roteador de modelos grátis. Ele escolhe um
// modelo grátis disponível e já cai para outro grátis sozinho quando a
// lista gira — por isso é o padrão, e não um modelo fixo: a lista de
// modelos :free muda com frequência. Se o roteador falhar, o código tenta
// o Gemma 4 26B grátis (confirmado na lista pública do OpenRouter em
// 11/12/2026). O modelo antigo ("qwen/qwen3.5-flash") não é :free — era
// pago — e por isso o fallback do OpenRouter nunca funcionaria com ele.
export const DEFAULT_OPENROUTER_MODEL = "openrouter/free";
export const DEFAULT_OPENROUTER_MODEL_FALLBACK =
  "google/gemma-4-26b-a4b-it:free";
// Reserva 3 do Cloudflare Workers AI: o mesmo gpt-oss-20b do Groq, com o ID
// do catálogo do Workers AI ("@cf/openai/gpt-oss-20b"). O 20b é o padrão
// porque gasta metade dos Neurons do 120b por conversa: com a cota grátis de
// 10.000 Neurons por dia, o 20b rende cerca de 300 conversas por dia e o
// 120b cerca de 160 (estimativa para 1.300 tokens de entrada e 300 de
// saída). O 120b (DEFAULT_CLOUDFLARE_MODEL_QUALITY) é a opção de mais
// qualidade, via BINO_CLOUDFLARE_MODEL.
export const DEFAULT_CLOUDFLARE_MODEL = "@cf/openai/gpt-oss-20b";
export const DEFAULT_CLOUDFLARE_MODEL_QUALITY = "@cf/openai/gpt-oss-120b";

export interface BrainResult {
  ok: boolean;
  text?: string;
  provider?: string;
  model?: string;
  status?: number;
  reason?: string;
  reasonCode?: string;
  /** Provedores tentados, na ordem (para o log — nunca vai para o usuário). */
  attempts?: string[];
  usage?: { inputTokens?: number; outputTokens?: number };
  /** Fontes do groundingMetadata (busca web), nunca do texto do modelo. */
  groundingSources?: WebSearchSource[];
}

// ---------------------------------------------------------------------------
// Fallback — o que é "o provedor caiu" (e o que NÃO é)
// ---------------------------------------------------------------------------
// Transitório (troca de provedor): 429 (limite), 408 (tempo esgotado),
// 5xx (falha do servidor, incluindo o 503 de sobrecarga do Gemini) e
// ausência de status (timeout, erro de rede ou resposta vazia).
// Definitivo (NÃO troca): qualquer outro 4xx — 400 (pedido inválido),
// 401/403 (chave sem permissão) e 404 (modelo não existe). Nesses casos o
// problema é a configuração ou o pedido, e o outro provedor receberia o
// mesmo pedido; trocar só esconderia o erro real e queimaria a cota dele.

export function isTransientProviderStatus(
  status: number | undefined,
): boolean {
  if (status === undefined) return true;
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

const BRAIN_TIMEOUT_MS = 12_000;


const BRAIN_TEMPERATURE: Record<BinoRole, number> = {
  chat: 0.7,
  moderator: 0.2,
  feed: 0.5,
  admin: 0.2,
};

interface ProviderConfig {
  name: string;
  apiKey: string | undefined;
  /** Só o Cloudflare usa: o ID da conta vai na URL, não no header. */
  accountId?: string;
  model: string;
}

export function getProviderConfigs(): ProviderConfig[] {
  const order = (Deno.env.get("BINO_PROVIDER_ORDER") ?? "gemini,groq,openrouter,cloudflare")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  const cloudflareAccountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID");
  const byName: Record<string, ProviderConfig> = {
    gemini: {
      name: "gemini",
      apiKey: Deno.env.get("GEMINI_API_KEY"),
      model: Deno.env.get("BINO_GEMINI_MODEL") ?? DEFAULT_GEMINI_MODEL,
    },
    groq: {
      name: "groq",
      apiKey: Deno.env.get("GROQ_API_KEY"),
      model: Deno.env.get("BINO_GROQ_MODEL") ?? DEFAULT_GROQ_MODEL,
    },
    openrouter: {
      name: "openrouter",
      apiKey: Deno.env.get("OPENROUTER_API_KEY"),
      model: Deno.env.get("BINO_OPENROUTER_MODEL") ?? DEFAULT_OPENROUTER_MODEL,
    },
    // O Cloudflare precisa das DUAS credenciais: token e account ID. Sem
    // o account ID a URL nem pode ser montada, então o token sozinho não
    // configura a reserva — ela é pulada como se não existisse.
    cloudflare: {
      name: "cloudflare",
      apiKey: cloudflareAccountId
        ? Deno.env.get("CLOUDFLARE_API_TOKEN")
        : undefined,
      accountId: cloudflareAccountId,
      model: Deno.env.get("BINO_CLOUDFLARE_MODEL") ??
        DEFAULT_CLOUDFLARE_MODEL,
    },
  };

  const ordered = order
    .map((name) => byName[name])
    .filter((config): config is ProviderConfig => Boolean(config));
  // Provedores fora da ordem configurada entram no fim, na ordem padrão.
  for (const name of ["gemini", "groq", "openrouter", "cloudflare"]) {
    if (!order.includes(name)) ordered.push(byName[name]);
  }
  return ordered;
}

// Texto da resposta do Gemini, sem confiar no formato: `parts`
// fora de array, item null ou `text` não-string viram texto vazio
// (erro tratável de quem chama), nunca exceção/500 solto.
export function geminiResponseText(data: unknown): string {
  const candidates = (data as { candidates?: unknown } | null)?.candidates;
  if (!Array.isArray(candidates)) return "";
  const parts = (candidates[0] as { content?: { parts?: unknown } } | null)
    ?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .map((part) =>
      part && typeof part === "object" &&
        typeof (part as { text?: unknown }).text === "string"
        ? (part as { text: string }).text
        : ""
    )
    .join("")
    .trim();
}

export function geminiUsage(data: unknown): BrainResult["usage"] {
  const usage = (data as { usageMetadata?: Record<string, unknown> } | null)
    ?.usageMetadata;
  if (!usage) return undefined;
  const input = Number(usage.promptTokenCount ?? 0);
  const output = Number(usage.candidatesTokenCount ?? 0) +
    Number(usage.thoughtsTokenCount ?? 0);
  return {
    inputTokens: Number.isFinite(input) ? Math.max(0, Math.trunc(input)) : 0,
    outputTokens: Number.isFinite(output) ? Math.max(0, Math.trunc(output)) : 0,
  };
}

export function openAiUsage(data: unknown): BrainResult["usage"] {
  const usage = (data as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage) return undefined;
  const input = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0);
  const output = Number(usage.completion_tokens ?? usage.output_tokens ?? 0);
  return {
    inputTokens: Number.isFinite(input) ? Math.max(0, Math.trunc(input)) : 0,
    outputTokens: Number.isFinite(output) ? Math.max(0, Math.trunc(output)) : 0,
  };
}

async function callGemini(
  config: ProviderConfig,
  role: BinoRole,
  prompt: string,
  history: BinoHistoryMessage[] = [],
): Promise<BrainResult> {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent`;

  const contents: Array<{
    role: "user" | "model";
    parts: Array<{ text: string }>;
  }> = [
    ...history.map((message) => ({
      role: (message.role === "bino" ? "model" : "user") as "user" | "model",
      parts: [{ text: message.text }],
    })),
    { role: "user" as const, parts: [{ text: prompt }] },
  ];

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": config.apiKey ?? "",
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_PROMPTS[role] }] },
      contents,
      generationConfig: {
        temperature: BRAIN_TEMPERATURE[role],
        maxOutputTokens: 500,
      },
    }),
    signal: AbortSignal.timeout(BRAIN_TIMEOUT_MS),
  });

  if (!response.ok) {
    return {
      ok: false,
      provider: "gemini",
      model: config.model,
      status: response.status,
    };
  }

  let data: {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
  };
  try {
    data = await response.json() as typeof data;
  } catch {
    // Corpo truncado/malformado num 2xx: erro tratável, nunca 500 solto.
    return {
      ok: false,
      provider: "gemini",
      model: config.model,
      status: 503,
    };
  }
  const text = geminiResponseText(data);


  if (!text) return { ok: false, provider: "gemini", model: config.model };
  return { ok: true, text, provider: "gemini", model: config.model, usage: geminiUsage(data) };
}

/**
 * Busca web sob demanda (PR 4.2): Gemini com a ferramenta
 * google_search, sem histórico e sem contexto — só o prompt técnico
 * já sanitizado. Sucesso exige texto E fontes no groundingMetadata;
 * sem grounding, 403/429 ou timeout, devolve falha tratável para o
 * orquestrador cair na biblioteca com aviso, sem inventar e sem
 * debitar o subteto. Nenhuma reserva entra nesta rota.
 */
export async function callGeminiWebSearch(
  prompt: string,
): Promise<BrainResult> {
  const config = getProviderConfigs().find((provider) =>
    provider.name === "gemini"
  );
  if (!config?.apiKey) {
    return { ok: false, provider: "gemini", status: 503, attempts: [] };
  }
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": config.apiKey,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPTS.chat }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: {
          temperature: BRAIN_TEMPERATURE.chat,
          maxOutputTokens: 500,
        },
      }),
      signal: AbortSignal.timeout(BINO_WEB_SEARCH_TIMEOUT_MS),
    });
  } catch {
    // Timeout ou rede: fallback da biblioteca, nunca 5xx para o motorista.
    return {
      ok: false,
      provider: "gemini",
      model: config.model,
      attempts: ["gemini"],
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      provider: "gemini",
      model: config.model,
      status: response.status,
      attempts: ["gemini"],
    };
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      provider: "gemini",
      model: config.model,
      status: 503,
      attempts: ["gemini"],
    };
  }
  const text = geminiResponseText(data);
  const sources = groundingSources(data);
  if (!text || sources.length === 0) {
    // Resposta sem grounding não é busca: não debita e não cita fonte.
    return {
      ok: false,
      provider: "gemini",
      model: config.model,
      attempts: ["gemini"],
      usage: geminiUsage(data),
    };
  }
  return {
    ok: true,
    text,
    provider: "gemini",
    model: config.model,
    attempts: ["gemini"],
    usage: geminiUsage(data),
    groundingSources: sources,
  };
}

async function callGroq(
  config: ProviderConfig,
  role: BinoRole,
  prompt: string,
  history: BinoHistoryMessage[] = [],
): Promise<BrainResult> {
  const url = "https://api.groq.com/openai/v1/chat/completions";

  // Modelos gpt-oss do Groq são modelos de RACIOCÍNIO: eles gastam tokens
  // "pensando" antes de responder, e esse raciocínio sai do mesmo orçamento
  // de max_tokens. Com 500 tokens o raciocínio comia o orçamento todo e a
  // resposta vinha vazia ou cortada — por isso o Groq usa 1024 tokens e
  // reasoning_effort "low" (raciocínio curto, resposta direta).
  const isGroqReasoningModel = config.model.startsWith("openai/gpt-oss");

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey ?? ""}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: SYSTEM_PROMPTS[role] },
        ...history.map((message) => ({
          role: message.role === "bino" ? "assistant" : "user",
          content: message.text,
        })),
        { role: "user", content: prompt },
      ],
      temperature: BRAIN_TEMPERATURE[role],
      max_tokens: isGroqReasoningModel ? 1024 : 500,
      ...(isGroqReasoningModel ? { reasoning_effort: "low" } : {}),
    }),
    signal: AbortSignal.timeout(BRAIN_TIMEOUT_MS),
  });

  if (!response.ok) {
    return {
      ok: false,
      provider: "groq",
      model: config.model,
      status: response.status,
    };
  }

  const data = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = (data.choices?.[0]?.message?.content ?? "").trim();

  if (!text) {
    return { ok: false, provider: "groq", model: config.model };
  }
  return { ok: true, text, provider: "groq", model: config.model, usage: openAiUsage(data) };
}

async function callOpenRouter(
  config: ProviderConfig,
  role: BinoRole,
  prompt: string,
  history: BinoHistoryMessage[] = [],
): Promise<BrainResult> {
  // Reserva 1 do Bino. Os modelos grátis do OpenRouter (ID terminado em
  // ":free") giram com frequência: o roteador "openrouter/free" escolhe um
  // modelo grátis disponível e já cai para outro grátis sozinho. Se o
  // roteador falhar, tenta o Gemma 4 26B grátis, confirmado na lista pública
  // de modelos do OpenRouter em 11/12/2026.
  // - 404 no modelo = ele sumiu da lista grátis: tenta o próximo modelo.
  // - 408/5xx ou resposta vazia = o provedor daquele modelo caiu: tenta o
  //   próximo modelo.
  // - 429 no grátis é o teto diário (50/dia sem crédito comprado, 1.000/dia
  //   com US$ 10 comprados): não adianta gastar outra chamada no mesmo
  //   provedor — devolve o 429 e a cadeia segue para o Groq, se houver
  //   chave dele.
  // - Outro 4xx (400, 401, 403) é erro de configuração: devolve e para.
  // Se nenhum modelo grátis responder, um 404 em todos eles é
  // indisponibilidade do provedor (a lista girou), não pedido inválido:
  // devolve 503 para a cadeia seguir para o Groq, se houver chave dele.
  const models = [...new Set([
    config.model,
    Deno.env.get("BINO_OPENROUTER_MODEL_FALLBACK") ??
      DEFAULT_OPENROUTER_MODEL_FALLBACK,
  ])];

  let lastStatus: number | undefined;
  let lastModel = models[models.length - 1];
  for (const model of models) {
    lastModel = model;
    let response: Response;
    try {
      response = await fetch(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey ?? ""}`,
            "HTTP-Referer":
              "https://space-truck-daniellima2308s-projects.vercel.app",
            "X-Title": "Space-Truck Bino",
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: SYSTEM_PROMPTS[role] },
              ...history.map((message) => ({
                role: message.role === "bino" ? "assistant" : "user",
                content: message.text,
              })),
              { role: "user", content: prompt },
            ],
            temperature: BRAIN_TEMPERATURE[role],
            // O roteador grátis pode escolher um modelo de RACIOCÍNIO, e os
            // tokens de raciocínio saem do mesmo orçamento de max_tokens
            // (docs do OpenRouter): com 500 o pensamento comia o orçamento
            // e a resposta vinha vazia/cortada, igual ao Groq gpt-oss.
            // reasoning effort "low" limita o pensamento (~20% do
            // orçamento) e exclude não devolve o raciocínio na resposta.
            max_tokens: 1024,
            reasoning: { effort: "low", exclude: true },
          }),
          signal: AbortSignal.timeout(BRAIN_TIMEOUT_MS),
        },
      );
    } catch {
      // Timeout ou erro de rede: tenta o próximo modelo grátis.
      lastStatus = undefined;
      continue;
    }

    if (response.ok) {
      const data = await response.json() as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = (data.choices?.[0]?.message?.content ?? "").trim();
      if (text) {
        return { ok: true, text, provider: "openrouter", model, usage: openAiUsage(data) };
      }
      // Resposta vazia: tenta o próximo modelo grátis.
      lastStatus = undefined;
      continue;
    }

    lastStatus = response.status;
    if (
      response.status === 404 || response.status === 408 ||
      response.status >= 500
    ) {
      continue;
    }
    return {
      ok: false,
      provider: "openrouter",
      model,
      status: response.status,
    };
  }

  return {
    ok: false,
    provider: "openrouter",
    model: lastModel,
    status: lastStatus === 429 ? 429 : 503,
  };
}

async function callCloudflare(
  config: ProviderConfig,
  role: BinoRole,
  prompt: string,
  history: BinoHistoryMessage[] = [],
): Promise<BrainResult> {
  // Reserva 3 do Bino (Workers AI, docs oficiais da Cloudflare, conferido
  // em 11/12/2026):
  // - Endpoint OpenAI-compatível de Chat Completions:
  //   POST https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1/chat/completions
  //   (developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/)
  // - Autenticação: API token com permissão Workers AI Read, no header
  //   "Authorization: Bearer {token}"; o account ID vai na URL. O token é
  //   criado no painel em Workers AI → Use REST API → Create a Workers AI
  //   API Token (developers.cloudflare.com/workers-ai/get-started/rest-api/).
  // - Modelo: "@cf/openai/gpt-oss-20b" (catálogo do Workers AI,
  //   developers.cloudflare.com/workers-ai/models/gpt-oss-120b/ para o 120b).
  //   O gpt-oss é modelo de raciocínio: igual ao Groq, usa reasoning_effort
  //   "low" e 1.024 tokens de saída, senão o raciocínio come o orçamento e
  //   a resposta vem vazia ou cortada.
  // - Resposta no mesmo formato de chat completions do Groq/OpenRouter:
  //   choices[0].message.content.
  // - Grátis: 10.000 Neurons por dia, sem cartão, zerando às 00:00 UTC
  //   (developers.cloudflare.com/workers-ai/platform/pricing/). Quando a
  //   cota acaba, o Workers Free devolve erro e a função responde o
  //   "ia_indisponivel" de sempre — não há cobrança surpresa no plano grátis.
  const url =
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId ?? "")}/ai/v1/chat/completions`;

  const isReasoningModel = config.model.includes("gpt-oss");

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey ?? ""}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: SYSTEM_PROMPTS[role] },
        ...history.map((message) => ({
          role: message.role === "bino" ? "assistant" : "user",
          content: message.text,
        })),
        { role: "user", content: prompt },
      ],
      temperature: BRAIN_TEMPERATURE[role],
      max_tokens: isReasoningModel ? 1024 : 500,
      ...(isReasoningModel ? { reasoning_effort: "low" } : {}),
    }),
    signal: AbortSignal.timeout(BRAIN_TIMEOUT_MS),
  });

  if (!response.ok) {
    return {
      ok: false,
      provider: "cloudflare",
      model: config.model,
      status: response.status,
    };
  }

  const data = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = (data.choices?.[0]?.message?.content ?? "").trim();

  if (!text) {
    return { ok: false, provider: "cloudflare", model: config.model };
  }
  return { ok: true, text, provider: "cloudflare", model: config.model, usage: openAiUsage(data) };
}

export async function callBrain(
  role: BinoRole,
  prompt: string,
  history: BinoHistoryMessage[] = [],
): Promise<BrainResult> {
  const providers = getProviderConfigs();
  const configured = providers.filter((provider) => provider.apiKey);

  if (configured.length === 0) {
    // Sem chave, NÃO chama rede nenhuma.
    return {
      ok: false,
      status: 503,
      reasonCode: "ia_nao_configurada",
      reason:
        "Ainda não fui ligado. Falta configurar minha chave.",
      attempts: [],
    };
  }

  // Cadeia Gemini → Groq → OpenRouter → Cloudflare, na ordem configurada.
  // O MESMO prompt, a MESMA persona e o MESMO histórico vão para qualquer
  // provedor — o usuário não percebe a troca, só o log registra quem
  // respondeu. Provedor sem credencial nem entra na lista `configured`:
  // hoje o Groq é pulado (sem GROQ_API_KEY) e o Cloudflare também é pulado
  // até o Daniel criar o token e o account ID.
  const attempted: string[] = [];
  for (const provider of configured) {
    attempted.push(provider.name);
    try {
      let result: BrainResult;
      if (provider.name === "gemini") {
        result = await callGemini(provider, role, prompt, history);
      } else if (provider.name === "groq") {
        result = await callGroq(provider, role, prompt, history);
      } else if (provider.name === "cloudflare") {
        result = await callCloudflare(provider, role, prompt, history);
      } else {
        result = await callOpenRouter(provider, role, prompt, history);
      }
      if (result.ok) return { ...result, attempts: attempted };
      console.error("[bino] brain_provider_failed", {
        provider: provider.name,
        model: provider.model,
        status: result.status ?? null,
      });
      // Erro definitivo (4xx que não é transitório): o problema é a
      // configuração ou o pedido — para a cadeia aqui, não adianta tentar
      // o próximo provedor com o mesmo pedido.
      if (
        result.status !== undefined &&
        !isTransientProviderStatus(result.status)
      ) {
        break;
      }
    } catch (error) {
      // Timeout ou falha de rede: transitório, tenta o próximo provedor.
      console.error("[bino] brain_provider_error", {
        provider: provider.name,
        model: provider.model,
        error: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  // Todos os provedores configurados falharam (ou o erro foi definitivo):
  // erro de serviço em pt-BR, sem detalhe interno para o usuário.
  return {
    ok: false,
    status: 503,
    reasonCode: "ia_indisponivel",
    reason:
      "Tô indisponível no momento. Tenta de novo em alguns minutos.",
    attempts: attempted,
  };
}

// ---------------------------------------------------------------------------
// Transcrição de áudio — o próprio Gemini ouve (multimodal)
// ---------------------------------------------------------------------------
// Sem provedor novo: a chave do Gemini já está no Supabase e o modelo
// aceita áudio inline (audio/webm do Android, audio/mp4 do iPhone). As
// reservas de texto (Groq/OpenRouter/Cloudflare) não ouvem áudio neste
// caminho — se o Gemini estiver fora, o áudio espera, com erro em pt-BR.
// A transcrição NÃO é a resposta: ela vira a pergunta do usuário e passa
// pelas mesmas regras e sanitização de um texto digitado.

