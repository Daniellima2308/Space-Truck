// Download de mídia da Meta para o WhatsApp canônico (5.3).
// Módulo testável: rede, credenciais e limites entram por
// parâmetro; o webhook só passa o ambiente. A URL da mídia vence
// em minutos, então resolve e baixa na mesma execução.

import {
  MAX_WHATSAPP_MEDIA_BYTES,
  normalizeMetaSha256,
  validateMediaMeta,
} from "./whatsapp.ts";

export { normalizeMetaSha256 };

export interface WhatsAppMediaDownloadOptions {
  token: string;
  phoneNumberId: string;
  fetchFn?: typeof fetch;
  maxBytes?: number;
  metaTimeoutMs?: number;
  fileTimeoutMs?: number;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes as BufferSource),
  );
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

/**
 * Baixa áudio/foto conferindo vínculo com o número oficial,
 * tipo, tamanho durante a leitura, timeout e SHA-256 quando a
 * Meta informa. Sem token ou sem phone_number_id falha fechado:
 * mídia sem conferência de dono nunca entra no núcleo.
 */
export async function downloadWhatsAppMedia(
  mediaId: string,
  kind: "audio" | "image",
  expectedSha256: string | undefined,
  options: WhatsAppMediaDownloadOptions,
): Promise<{ data: string; mimeType: string } | null> {
  const fetchFn = options.fetchFn ?? fetch;
  const maxBytes = options.maxBytes ?? MAX_WHATSAPP_MEDIA_BYTES;
  if (
    !options.token || !options.phoneNumberId ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(mediaId)
  ) return null;
  const metaUrl = new URL(
    `https://graph.facebook.com/v23.0/${encodeURIComponent(mediaId)}`,
  );
  metaUrl.searchParams.set("phone_number_id", options.phoneNumberId);
  const metaRes = await fetchFn(metaUrl, {
    headers: { Authorization: `Bearer ${options.token}` },
    signal: AbortSignal.timeout(options.metaTimeoutMs ?? 15_000),
  }).catch(() => null);
  if (!metaRes?.ok) return null;
  const meta = await metaRes.json().catch(() => null) as {
    url?: unknown;
    mime_type?: unknown;
    file_size?: unknown;
    sha256?: unknown;
  } | null;
  const mimeType = validateMediaMeta(kind, meta?.mime_type, meta?.file_size);
  if (!mimeType || typeof meta?.url !== "string") return null;
  let mediaUrl: URL;
  try {
    mediaUrl = new URL(meta.url);
  } catch {
    return null;
  }
  if (mediaUrl.protocol !== "https:") return null;
  const fileRes = await fetchFn(mediaUrl, {
    headers: { Authorization: `Bearer ${options.token}` },
    signal: AbortSignal.timeout(options.fileTimeoutMs ?? 30_000),
  }).catch(() => null);
  if (!fileRes?.ok) return null;
  const declared = Number(fileRes.headers.get("content-length") ?? 0);
  if (declared > maxBytes || !fileRes.body) return null;
  const reader = fileRes.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch {
      return null;
    }
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(chunk.value);
  }
  if (!total) return null;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const expected = normalizeMetaSha256(expectedSha256) ??
    normalizeMetaSha256(meta.sha256);
  if (expected && (await sha256Hex(bytes)) !== expected) return null;
  return { data: bytesToBase64(bytes), mimeType };
}
