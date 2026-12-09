import { supabase } from "@/integrations/supabase/client";

const failure = () => new Error("Não foi possível confirmar o comprovante. Seus dados foram preservados.");
const imagePattern = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const maxBytes = 5 * 1024 * 1024;
type ReceiptReference = { kind: "local"; data: string; mime: string; base64: string } | { kind: "remote"; path: string };

export function parseReceipt(value: string, owner: string, origin = new URL(import.meta.env.VITE_SUPABASE_URL).origin): ReceiptReference {
  const local = imagePattern.exec(value);
  if (!owner) throw failure();
  if (local && local[2].length <= Math.ceil(maxBytes / 3) * 4) {
    return { kind: "local", data: value, mime: "image/" + local[1], base64: local[2] };
  }
  let path = value;
  if (/^https?:\/\//.test(value)) {
    let url: URL;
    try { url = new URL(value); } catch { throw failure(); }
    const prefix = "/storage/v1/object/public/receipts/";
    if (url.origin !== origin || url.username || url.password || url.search || url.hash || !url.pathname.startsWith(prefix)) throw failure();
    try { path = decodeURIComponent(url.pathname.slice(prefix.length)); } catch { throw failure(); }
  }
  const parts = path.split("/");
  if (parts.length !== 2 || parts[0] !== owner || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,180}$/.test(parts[1])) throw failure();
  return { kind: "remote", path };
}

// The compatibility build writes legacy URL references while its new reader
// already accepts both formats. Neither format grants access to a private object.
function storedReference(path: string): string {
  const format=import.meta.env.VITE_RECEIPT_REFERENCE_FORMAT;
  if (format === undefined || format === "legacy-url") return supabase.storage.from("receipts").getPublicUrl(path).data.publicUrl;
  if (format === "canonical") return path;
  throw failure();
}

// Stable per-account content address: a response lost during upload is reconciled
// by checking the same bytes, never by overwriting a different file.
export async function persistReceipt(value: string | null | undefined, owner: string, cancelled = () => false): Promise<string | null> {
  if (!value) return null;
  if (cancelled()) throw failure();
  const ref = parseReceipt(value, owner);
  if (ref.kind === "remote") return storedReference(ref.path);
  const bytes = Uint8Array.from(atob(ref.base64), ch => ch.charCodeAt(0));
  if (!bytes.length || bytes.length > maxBytes) throw failure();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
  const ext = ref.mime === "image/jpeg" ? "jpg" : ref.mime.split("/")[1];
  const path = owner + "/" + hash + "." + ext;
  if (cancelled()) throw failure();
  const bucket = supabase.storage.from("receipts");
  try {
    const result = await bucket.upload(path, bytes, {contentType: ref.mime, cacheControl: "0", upsert: false});
    if (!result.error) {
      if (cancelled()) throw failure();
      return storedReference(path);
    }
  } catch {
    // Uncertain upload: reconcile, unless the original session was cancelled.
  }
  if (cancelled()) throw failure();
  const {data, error} = await bucket.download(path);
  if (error || !data || cancelled()) throw failure();
  // Some browser/test Blob implementations expose FileReader but not arrayBuffer.
  const buffer = typeof data.arrayBuffer === "function" ? await data.arrayBuffer() :
    await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(failure());
      reader.onerror = () => reject(failure());
      reader.onabort = () => reject(failure());
      reader.readAsArrayBuffer(data);
    });
  const saved = new Uint8Array(buffer);
  if (cancelled() || saved.length !== bytes.length || saved.some((b,i) => b !== bytes[i])) throw failure();
  return storedReference(path);
}

// Never persist a bearer URL. Caller revokes object URLs and discards stale
// responses when account/value changes. No signed link expiry in the UI.
export async function loadReceipt(value: string, owner: string): Promise<{src: string; revoke: () => void}> {
  const ref = parseReceipt(value, owner);
  if (ref.kind === "local") return {src: ref.data, revoke: () => {}};
  const {data, error} = await supabase.storage.from("receipts").download(ref.path);
  if (error || !data || !/^image\/(jpeg|png|webp)$/.test(data.type)) throw failure();
  const src = URL.createObjectURL(data);
  return {src, revoke: () => URL.revokeObjectURL(src)};
}
