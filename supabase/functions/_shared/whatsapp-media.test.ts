import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  downloadWhatsAppMedia,
  normalizeMetaSha256,
} from "./whatsapp-media.ts";

const BYTES = new TextEncoder().encode("comprovante-de-teste");

async function hashes(bytes: Uint8Array) {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes as BufferSource),
  );
  const hex = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return { hex, base64: btoa(binary) };
}

function mockFetch(input: {
  sha256?: string;
  body?: Uint8Array;
  chunks?: Uint8Array[];
  fileSize?: number;
  hangFile?: boolean;
  calls?: string[];
}): typeof fetch {
  return ((url: string | URL, init?: RequestInit) => {
    const href = String(url);
    input.calls?.push(href);
    if (new URL(href).hostname === "graph.facebook.com") {
      return Promise.resolve(Response.json({
        url: "https://media.example.invalid/file",
        mime_type: "image/jpeg",
        file_size: input.fileSize ?? (input.body ?? BYTES).byteLength,
        ...(input.sha256 ? { sha256: input.sha256 } : {}),
      }));
    }
    if (input.hangFile) {
      return new Promise<Response>((_resolve, reject) => {
        // Espelha o fetch real: o AbortSignal do timeout rejeita.
        const signal = init?.signal;
        signal?.addEventListener("abort", () =>
          reject(new DOMException("timeout", "TimeoutError")));
      });
    }
    const chunks = input.chunks ?? [input.body ?? BYTES];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    return Promise.resolve(new Response(stream, { status: 200 }));
  }) as typeof fetch;
}

const OPTIONS = { token: "token-teste", phoneNumberId: "123456" };

Deno.test("hash da Meta em base64 normaliza e confere no download", async () => {
  const { hex, base64 } = await hashes(BYTES);
  assertEquals(normalizeMetaSha256(base64), hex);
  assertEquals(normalizeMetaSha256(hex.toUpperCase()), hex);
  assertEquals(normalizeMetaSha256("nao-e-hash"), undefined);
  const calls: string[] = [];
  const media = await downloadWhatsAppMedia("media1", "image", base64, {
    ...OPTIONS,
    fetchFn: mockFetch({ sha256: base64, calls }),
  });
  assert(media);
  assertEquals(media.mimeType, "image/jpeg");
  assertEquals(atob(media.data), "comprovante-de-teste");
  assert(calls[0].includes("phone_number_id=123456"));
});

Deno.test("hash divergente recusa a mídia antes do núcleo", async () => {
  const other = await hashes(new TextEncoder().encode("outro-arquivo"));
  const media = await downloadWhatsAppMedia("media1", "image", other.base64, {
    ...OPTIONS,
    fetchFn: mockFetch({ sha256: other.base64 }),
  });
  assertEquals(media, null);
});

Deno.test("sem phone_number_id falha fechado sem chamar a Meta", async () => {
  const calls: string[] = [];
  const media = await downloadWhatsAppMedia("media1", "image", undefined, {
    token: "token-teste",
    phoneNumberId: "",
    fetchFn: mockFetch({ calls }),
  });
  assertEquals(media, null);
  assertEquals(calls.length, 0);
});

Deno.test("limite estourado durante a leitura recusa a mídia", async () => {
  const media = await downloadWhatsAppMedia("media1", "image", undefined, {
    ...OPTIONS,
    maxBytes: 10,
    fetchFn: mockFetch({
      fileSize: 10,
      chunks: [new Uint8Array(8), new Uint8Array(8)],
    }),
  });
  assertEquals(media, null);
});

Deno.test("timeout no arquivo recusa a mídia sem travar", async () => {
  const media = await downloadWhatsAppMedia("media1", "image", undefined, {
    ...OPTIONS,
    fileTimeoutMs: 20,
    fetchFn: mockFetch({ hangFile: true }),
  });
  assertEquals(media, null);
});
