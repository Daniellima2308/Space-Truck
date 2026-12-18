"""Serviço de voz do Bino — Piper pt_BR-faber-medium (Cloud Run).

Contrato (o mesmo do services/voice-qwen):
    GET  /health                  -> {"status": "ok", ...}   (sem autenticação)
    POST /tts {"text": "..."}     -> audio/wav (PCM16 mono)
         Authorization: Bearer <VOICE_SERVICE_TOKEN>

Somente biblioteca padrão no servidor HTTP. O Piper é importado de forma
preguiçosa (lazy) dentro do sintetizador, então importar este módulo — e
rodar os testes unitários — não baixa nem carrega modelo nenhum.
"""

from __future__ import annotations

import hashlib
import hmac
import io
import json
import logging
import os
import re
import threading
import time
import wave
from collections import OrderedDict
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

logger = logging.getLogger("voice-faber")

VOICE_NAME = "pt_BR-faber-medium"
DEFAULT_SAMPLE_RATE = 22050
# Base de treino exigida: a versão antiga do faber foi fine-tuned da voz
# lessac (licença não comercial); a versão atual é fine-tuned de
# hifi_tts_92 (CC BY 4.0). O MODEL_CARD baixado no build precisa confirmar.
REQUIRED_MODEL_CARD_BASE = "hifi_tts_92"

MAX_BODY_BYTES = 64 * 1024


# --------------------------------------------------------------------------
# Texto: normalização e divisão em trechos com pausas naturais
# --------------------------------------------------------------------------

@dataclass(frozen=True)
class Chunk:
    text: str
    pause_after_ms: int


_ABBREVIATIONS = ("Sr.", "Sra.", "Dr.", "Dra.", "Prof.", "Profa.", "etc.", "Av.", "pág.")
_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+(?=[A-ZÀ-Ú0-9\"“'‘(])")
_CLAUSE_END = re.compile(r"(?<=[,;:])\s+")


def normalize_text(text: str) -> str:
    """Colapsa espaços; preserva quebras de parágrafo como pausa maior."""
    paragraphs = [p for p in text.strip().split("\n\n")]
    cleaned = [" ".join(p.split()) for p in paragraphs if p.strip()]
    return "\n\n".join(cleaned)


def _protect_abbreviations(text: str) -> tuple[str, dict[str, str]]:
    placeholders: dict[str, str] = {}
    for i, abbr in enumerate(_ABBREVIATIONS):
        token = f"\u0001{i}\u0001"
        if abbr in text:
            placeholders[token] = abbr
            text = text.replace(abbr, token)
    return text, placeholders


def _restore(text: str, placeholders: dict[str, str]) -> str:
    for token, abbr in placeholders.items():
        text = text.replace(token, abbr)
    return text


def _pause_for(segment: str, default_ms: int) -> int:
    tail = segment.rstrip()
    if tail.endswith("…") or tail.endswith("..."):
        return 500
    if tail.endswith((".", "!", "?")):
        return 350
    if tail.endswith((";", ":")):
        return 220
    if tail.endswith(","):
        return 160
    return default_ms


def _split_long(segment: str, max_chars: int) -> list[str]:
    """Quebra um trecho longo em vírgulas/ponto-e-vírgula e, se preciso, palavras."""
    if len(segment) <= max_chars:
        return [segment]
    parts: list[str] = []
    current = ""
    for piece in _CLAUSE_END.split(segment):
        candidate = f"{current} {piece}".strip() if current else piece
        if len(candidate) <= max_chars:
            current = candidate
            continue
        if current:
            parts.append(current)
        while len(piece) > max_chars:
            cut = piece.rfind(" ", 0, max_chars)
            if cut <= 0:
                cut = max_chars
            parts.append(piece[:cut].strip())
            piece = piece[cut:].strip()
        current = piece
    if current:
        parts.append(current)
    return [p for p in parts if p]


def chunk_text(text: str, max_chars: int = 240) -> list[Chunk]:
    """Divide o texto em trechos faláveis com a pausa natural após cada um."""
    normalized = normalize_text(text)
    if not normalized:
        return []
    chunks: list[Chunk] = []
    paragraphs = normalized.split("\n\n")
    for p_idx, paragraph in enumerate(paragraphs):
        protected, placeholders = _protect_abbreviations(paragraph)
        sentences = _SENTENCE_END.split(protected)
        for s_idx, sentence in enumerate(sentences):
            sentence = _restore(sentence.strip(), placeholders)
            if not sentence:
                continue
            pieces = _split_long(sentence, max_chars)
            for piece_idx, piece in enumerate(pieces):
                is_last_piece = piece_idx == len(pieces) - 1
                if not is_last_piece:
                    pause = _pause_for(piece, 140)
                elif s_idx < len(sentences) - 1:
                    pause = _pause_for(piece, 350)
                elif p_idx < len(paragraphs) - 1:
                    pause = 600  # quebra de parágrafo
                else:
                    pause = 0  # último trecho: sem silêncio no fim
                chunks.append(Chunk(text=piece, pause_after_ms=pause))
    return chunks


# --------------------------------------------------------------------------
# Áudio: WAV PCM16 mono + silêncio
# --------------------------------------------------------------------------

def silence_pcm(duration_ms: int, sample_rate: int) -> bytes:
    frames = int(sample_rate * duration_ms / 1000)
    return b"\x00\x00" * frames


def build_wav(pcm: bytes, sample_rate: int) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)  # PCM16
        wav.setframerate(sample_rate)
        wav.writeframes(pcm)
    return buffer.getvalue()


# --------------------------------------------------------------------------
# Cache em memória (LRU por hash do texto normalizado)
# --------------------------------------------------------------------------

class AudioCache:
    def __init__(self, max_entries: int = 128, max_bytes: int = 64 * 1024 * 1024):
        self.max_entries = max(1, max_entries)
        self.max_bytes = max(1024, max_bytes)
        self._store: OrderedDict[str, bytes] = OrderedDict()
        self._bytes = 0
        self._lock = threading.Lock()
        self.hits = 0
        self.misses = 0

    @staticmethod
    def key_for(text: str) -> str:
        normalized = " ".join(normalize_text(text).split())
        return hashlib.sha256(f"{VOICE_NAME}\n{normalized}".encode("utf-8")).hexdigest()

    def get(self, key: str) -> bytes | None:
        with self._lock:
            value = self._store.get(key)
            if value is None:
                self.misses += 1
                return None
            self._store.move_to_end(key)
            self.hits += 1
            return value

    def put(self, key: str, value: bytes) -> None:
        if len(value) > self.max_bytes:
            return
        with self._lock:
            old = self._store.pop(key, None)
            if old is not None:
                self._bytes -= len(old)
            self._store[key] = value
            self._bytes += len(value)
            while len(self._store) > self.max_entries or self._bytes > self.max_bytes:
                _, evicted = self._store.popitem(last=False)
                self._bytes -= len(evicted)

    def __len__(self) -> int:
        with self._lock:
            return len(self._store)


# --------------------------------------------------------------------------
# Autenticação Bearer
# --------------------------------------------------------------------------

def check_bearer(authorization_header: str | None, expected_token: str | None) -> bool:
    """Fail-closed: sem token configurado, ninguém passa."""
    if not expected_token:
        return False
    if not authorization_header:
        return False
    scheme, _, presented = authorization_header.partition(" ")
    if scheme.lower() != "bearer" or not presented.strip():
        return False
    return hmac.compare_digest(presented.strip(), expected_token)


# --------------------------------------------------------------------------
# MODEL_CARD: conferência da base de treino (usada no build do Docker)
# --------------------------------------------------------------------------

def model_card_ok(card_text: str) -> bool:
    return REQUIRED_MODEL_CARD_BASE in card_text.lower()


def assert_model_card(path: str) -> None:
    with open(path, encoding="utf-8", errors="replace") as fh:
        card = fh.read()
    if not model_card_ok(card):
        raise SystemExit(
            f"MODEL_CARD em {path} não menciona a base {REQUIRED_MODEL_CARD_BASE!r}. "
            "Provavelmente é a versão antiga do faber (base lessac, sem licença "
            "comercial limpa). Build abortado de propósito."
        )


# --------------------------------------------------------------------------
# Sintetizador Piper (lazy; substituível nos testes por um fake)
# --------------------------------------------------------------------------

class PiperSynthesizer:
    """Callable: texto -> (pcm16_mono_bytes, sample_rate)."""

    def __init__(self, model_path: str):
        self.model_path = model_path
        self._voice = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._voice is not None

    def warmup(self) -> None:
        self._load()

    def _load(self):
        if self._voice is None:
            with self._lock:
                if self._voice is None:
                    try:  # piper-tts >= 1.9 renomeou o pacote para piper_tts
                        from piper_tts import PiperVoice
                    except ImportError:
                        from piper import PiperVoice  # type: ignore[no-redef]
                    self._voice = PiperVoice.load(self.model_path)
                    logger.info("modelo %s carregado de %s", VOICE_NAME, self.model_path)
        return self._voice

    def __call__(self, text: str) -> tuple[bytes, int]:
        voice = self._load()
        sample_rate = getattr(getattr(voice, "config", None), "sample_rate", DEFAULT_SAMPLE_RATE)
        pcm_parts: list[bytes] = []
        with self._lock:  # Piper não é thread-safe; serializa a síntese
            if hasattr(voice, "synthesize"):
                for chunk in voice.synthesize(text):
                    sample_rate = getattr(chunk, "sample_rate", sample_rate)
                    data = getattr(chunk, "audio_int16_bytes", None)
                    if data is None:  # versões antigas expõem array float
                        floats = getattr(chunk, "audio_float_array", [])
                        data = b"".join(
                            int(max(-1.0, min(1.0, float(s))) * 32767).to_bytes(2, "little", signed=True)
                            for s in floats
                        )
                    pcm_parts.append(bytes(data))
            else:  # API legada
                for raw in voice.synthesize_stream_raw(text):
                    pcm_parts.append(bytes(raw))
        return b"".join(pcm_parts), int(sample_rate)


def synthesize_text(text: str, synthesizer, cache: AudioCache) -> tuple[bytes, bool]:
    """Retorna (wav_bytes, veio_do_cache)."""
    key = AudioCache.key_for(text)
    cached = cache.get(key)
    if cached is not None:
        return cached, True
    chunks = chunk_text(text)
    if not chunks:
        raise ValueError("texto vazio")
    pcm_parts: list[bytes] = []
    sample_rate = DEFAULT_SAMPLE_RATE
    for chunk in chunks:
        pcm, sample_rate = synthesizer(chunk.text)
        pcm_parts.append(pcm)
        if chunk.pause_after_ms:
            pcm_parts.append(silence_pcm(chunk.pause_after_ms, sample_rate))
    wav = build_wav(b"".join(pcm_parts), sample_rate)
    cache.put(key, wav)
    return wav, False


# --------------------------------------------------------------------------
# HTTP (somente biblioteca padrão)
# --------------------------------------------------------------------------

def make_handler(synthesizer, cache: AudioCache, token: str | None, max_text_chars: int):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "voice-faber/1.0"

        def log_message(self, fmt, *args):  # sem texto do usuário no log
            logger.info("%s %s", self.command, self.path)

        def _send_json(self, status: int, payload: dict) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):  # noqa: N802 (nome exigido pelo http.server)
            if self.path in ("/health", "/"):
                self._send_json(200, {
                    "status": "ok",
                    "service": "voice-faber",
                    "voice": VOICE_NAME,
                    "model_loaded": bool(getattr(synthesizer, "loaded", True)),
                    "cache_entries": len(cache),
                })
            else:
                self._send_json(404, {"error": "rota não encontrada"})

        def do_POST(self):  # noqa: N802
            if self.path != "/tts":
                self._send_json(404, {"error": "rota não encontrada"})
                return
            if not token:
                self._send_json(503, {"error": "VOICE_SERVICE_TOKEN não configurado no servidor"})
                return
            if not check_bearer(self.headers.get("Authorization"), token):
                self._send_json(401, {"error": "não autorizado"})
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = 0
            if length <= 0 or length > MAX_BODY_BYTES:
                self._send_json(413, {"error": "corpo da requisição inválido ou grande demais"})
                return
            try:
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                self._send_json(400, {"error": "JSON inválido"})
                return
            text = payload.get("text") if isinstance(payload, dict) else None
            if not isinstance(text, str) or not text.strip():
                self._send_json(400, {"error": "campo 'text' é obrigatório e não pode ser vazio"})
                return
            if len(text) > max_text_chars:
                self._send_json(413, {"error": f"texto passa de {max_text_chars} caracteres"})
                return
            started = time.monotonic()
            try:
                wav, from_cache = synthesize_text(text, synthesizer, cache)
            except Exception:  # não vaza detalhe interno pro cliente
                logger.exception("falha na síntese (%d caracteres)", len(text))
                self._send_json(500, {"error": "falha ao gerar o áudio"})
                return
            logger.info("tts chars=%d cache=%s ms=%d", len(text), from_cache,
                        int((time.monotonic() - started) * 1000))
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(wav)))
            self.send_header("X-Cache", "HIT" if from_cache else "MISS")
            self.send_header("Cache-Control", "private, max-age=86400")
            self.end_headers()
            self.wfile.write(wav)

    return Handler


def create_server(host: str, port: int, synthesizer, cache: AudioCache,
                  token: str | None, max_text_chars: int = 2000) -> ThreadingHTTPServer:
    handler = make_handler(synthesizer, cache, token, max_text_chars)
    return ThreadingHTTPServer((host, port), handler)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8080"))  # Cloud Run injeta PORT
    token = os.environ.get("VOICE_SERVICE_TOKEN") or None
    model_path = os.environ.get(
        "PIPER_MODEL_PATH", "/app/voices/pt_BR-faber-medium.onnx")
    cache = AudioCache(
        max_entries=int(os.environ.get("CACHE_MAX_ENTRIES", "128")),
        max_bytes=int(os.environ.get("CACHE_MAX_MB", "64")) * 1024 * 1024,
    )
    synthesizer = PiperSynthesizer(model_path)
    # Aquece o modelo em paralelo: /health responde já, 1ª fala não espera o load.
    threading.Thread(target=_warmup_quietly, args=(synthesizer,), daemon=True).start()
    server = create_server(host, port, synthesizer, cache, token,
                           max_text_chars=int(os.environ.get("MAX_TEXT_CHARS", "2000")))
    logger.info("voice-faber ouvindo em %s:%d (token %s)", host, port,
                "configurado" if token else "AUSENTE — /tts responderá 503")
    server.serve_forever()


def _warmup_quietly(synthesizer: PiperSynthesizer) -> None:
    try:
        synthesizer.warmup()
    except Exception:
        logger.exception("warmup do modelo falhou; tentará de novo na 1ª requisição")


if __name__ == "__main__":
    main()
