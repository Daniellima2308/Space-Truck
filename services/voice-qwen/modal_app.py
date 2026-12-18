"""Serviço de voz do Bino — Qwen3-TTS 1.7B-Base clonando o faber (Modal, GPU L4).

Contrato (o mesmo do services/voice-faber):
    GET  /health                  -> {"status": "ok", ...}   (sem autenticação)
    POST /tts {"text": "..."}     -> audio/wav (PCM16 mono)
         Authorization: Bearer <VOICE_SERVICE_TOKEN>

A voz clonada é a do Piper pt_BR-faber-medium: o áudio de referência
(faber.wav) e a transcrição exata dele (faber.txt) ficam no Volume do Modal
"spacetruck-voice-qwen", em /reference/. Alternativa sem Volume: os segredos
FABER_REF_AUDIO_B64 (WAV em base64) e FABER_REF_TEXT no Secret do Modal.
O token vem do Secret "spacetruck-voice-qwen" (VOICE_SERVICE_TOKEN).

Deploy: modal deploy modal_app.py   (passo a passo no README.md)
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import os
import re
import threading
import wave
from collections import OrderedDict

import modal

try:
    from fastapi import Request
except ImportError:  # ambiente local sem FastAPI; na imagem do Modal existe
    Request = object  # type: ignore[assignment,misc]

APP_NAME = "spacetruck-voice-qwen"
MODEL_ID = "Qwen/Qwen3-TTS-12Hz-1.7B-Base"
VOLUME_NAME = "spacetruck-voice-qwen"
SECRET_NAME = "spacetruck-voice-qwen"
DATA_DIR = "/data"
REF_AUDIO_PATH = f"{DATA_DIR}/reference/faber.wav"
REF_TEXT_PATH = f"{DATA_DIR}/reference/faber.txt"

# Versões fixadas. qwen-tts==0.1.1 exige transformers==4.57.3 e
# accelerate==1.12.0 (pins duros do próprio pacote) — não subir sem testar.
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libsndfile1", "ffmpeg", "sox")
    .pip_install(
        "torch==2.7.0",
        "torchaudio==2.7.0",
        "qwen-tts==0.1.1",
        "transformers==4.57.3",
        "accelerate==1.12.0",
        "numpy==2.1.3",
        "soundfile==0.12.1",
        "fastapi==0.115.6",
        "huggingface-hub==0.34.0",
    )
    .env({"HF_HOME": f"{DATA_DIR}/hf", "TOKENIZERS_PARALLELISM": "false"})
)

app = modal.App(APP_NAME)
volume = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)
secret = modal.Secret.from_name(SECRET_NAME)


# --------------------------------------------------------------------------
# Utilidades puras (sem GPU): texto, WAV PCM16, cache, autenticação
# --------------------------------------------------------------------------

_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+(?=[A-ZÀ-Ú0-9\"“'‘(])")


def chunk_text(text: str, max_chars: int = 240) -> list[tuple[str, int]]:
    """[(trecho, pausa_depois_ms)] — mesmas pausas naturais do voice-faber."""
    paragraphs = [" ".join(p.split()) for p in text.strip().split("\n\n") if p.strip()]
    chunks: list[tuple[str, int]] = []
    for p_idx, paragraph in enumerate(paragraphs):
        sentences = [s.strip() for s in _SENTENCE_END.split(paragraph) if s.strip()]
        for s_idx, sentence in enumerate(sentences):
            pieces = [sentence]
            while any(len(p) > max_chars for p in pieces):
                split: list[str] = []
                for piece in pieces:
                    if len(piece) <= max_chars:
                        split.append(piece)
                        continue
                    cut = piece.rfind(",", 0, max_chars)
                    if cut < max_chars // 3:
                        cut = piece.rfind(" ", 0, max_chars)
                    if cut <= 0:
                        # Sem separador: corte duro garante progresso.
                        split.extend([piece[:max_chars], piece[max_chars:]])
                    else:
                        split.extend([piece[:cut + 1].strip(), piece[cut + 1:].strip()])
                pieces = [p for p in split if p]
            for piece_idx, piece in enumerate(pieces):
                if piece_idx < len(pieces) - 1:
                    pause = 160 if piece.endswith(",") else 140
                elif s_idx < len(sentences) - 1:
                    pause = 500 if piece.endswith(("...", "…")) else 350
                elif p_idx < len(paragraphs) - 1:
                    pause = 600
                else:
                    pause = 0
                chunks.append((piece, pause))
    return chunks


def float_to_pcm16(samples) -> bytes:
    """numpy float [-1, 1] (mono ou estéreo) -> PCM16 mono."""
    import numpy as np

    arr = np.asarray(samples, dtype=np.float64)
    if arr.ndim > 1:  # mistura canais pra mono
        arr = arr.mean(axis=1) if arr.shape[1] <= 8 else arr.mean(axis=0)
    arr = np.clip(arr, -1.0, 1.0)
    return (arr * 32767).astype("<i2").tobytes()


def build_wav(pcm: bytes, sample_rate: int) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm)
    return buffer.getvalue()


def silence_pcm(duration_ms: int, sample_rate: int) -> bytes:
    return b"\x00\x00" * int(sample_rate * duration_ms / 1000)


class AudioCache:
    """LRU em memória por hash do texto normalizado (some no scale-to-zero)."""

    def __init__(self, max_entries: int = 128, max_bytes: int = 64 * 1024 * 1024):
        self.max_entries = max(1, max_entries)
        self.max_bytes = max(1024, max_bytes)
        self._store: OrderedDict[str, bytes] = OrderedDict()
        self._bytes = 0
        self._lock = threading.Lock()

    @staticmethod
    def key_for(text: str) -> str:
        normalized = " ".join(text.split())
        return hashlib.sha256(f"{MODEL_ID}\n{normalized}".encode("utf-8")).hexdigest()

    def get(self, key: str) -> bytes | None:
        with self._lock:
            value = self._store.get(key)
            if value is not None:
                self._store.move_to_end(key)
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


def check_bearer(authorization_header: str | None, expected_token: str | None) -> bool:
    if not expected_token or not authorization_header:
        return False
    scheme, _, presented = authorization_header.partition(" ")
    if scheme.lower() != "bearer" or not presented.strip():
        return False
    return hmac.compare_digest(presented.strip(), expected_token)


def _reference() -> tuple[str, str]:
    """(caminho_do_wav_de_referência, transcrição_exata). Volume > Secret."""
    ref_text = os.environ.get("FABER_REF_TEXT", "").strip()
    if not ref_text and os.path.exists(REF_TEXT_PATH):
        with open(REF_TEXT_PATH, encoding="utf-8") as fh:
            ref_text = fh.read().strip()
    if os.path.exists(REF_AUDIO_PATH):
        audio_path = REF_AUDIO_PATH
    elif os.environ.get("FABER_REF_AUDIO_B64"):
        audio_path = "/tmp/faber-ref.wav"
        with open(audio_path, "wb") as fh:
            fh.write(base64.b64decode(os.environ["FABER_REF_AUDIO_B64"]))
    else:
        raise RuntimeError(
            f"Referência do faber não encontrada: suba {REF_AUDIO_PATH} no Volume "
            f"'{VOLUME_NAME}' ou defina FABER_REF_AUDIO_B64 no Secret (ver README)."
        )
    if not ref_text:
        raise RuntimeError(
            f"Transcrição da referência ausente: suba {REF_TEXT_PATH} no Volume "
            "ou defina FABER_REF_TEXT no Secret (ver README)."
        )
    return audio_path, ref_text


# --------------------------------------------------------------------------
# Modelo na GPU L4 + API HTTP
# --------------------------------------------------------------------------

@app.cls(
    image=image,
    gpu="L4",
    volumes={DATA_DIR: volume},
    secrets=[secret],
    scaledown_window=300,   # desliga após 5 min sem uso (não paga GPU parada)
    timeout=600,
    max_containers=1,       # teto de custo: nunca sobe uma 2ª GPU sozinho
)
@modal.concurrent(max_inputs=4)
class VoiceQwen:
    @modal.enter()
    def load(self):
        import torch
        from qwen_tts import Qwen3TTSModel

        self.cache = AudioCache(
            max_entries=int(os.environ.get("CACHE_MAX_ENTRIES", "128")),
            max_bytes=int(os.environ.get("CACHE_MAX_MB", "64")) * 1024 * 1024,
        )
        self.language = os.environ.get("QWEN_LANGUAGE", "Portuguese")
        self.max_text_chars = int(os.environ.get("MAX_TEXT_CHARS", "2000"))
        self._lock = threading.Lock()
        self.model = Qwen3TTSModel.from_pretrained(
            MODEL_ID,
            device_map="cuda:0",
            dtype=torch.bfloat16,
            attn_implementation="sdpa",  # sem flash-attn: instalação simples
        )
        ref_audio, ref_text = _reference()
        # Prompt de clone calculado uma vez e reutilizado em toda requisição.
        self.voice_clone_prompt = self.model.create_voice_clone_prompt(
            ref_audio=ref_audio,
            ref_text=ref_text,
            x_vector_only_mode=False,  # ICL: transfere timbre + prosódia
        )
        volume.commit()  # persiste o cache do HF no Volume p/ próximos cold starts

    def _synthesize(self, text: str) -> bytes:
        chunks = chunk_text(text)
        if not chunks:
            raise ValueError("texto vazio")
        pcm_parts: list[bytes] = []
        sample_rate = 24000
        with self._lock:  # uma geração por vez na GPU
            for piece, pause_ms in chunks:
                wavs, sample_rate = self.model.generate_voice_clone(
                    text=piece,
                    language=self.language,
                    voice_clone_prompt=self.voice_clone_prompt,
                    max_new_tokens=512,
                )
                pcm_parts.append(float_to_pcm16(wavs[0]))
                if pause_ms:
                    pcm_parts.append(silence_pcm(pause_ms, sample_rate))
        return build_wav(b"".join(pcm_parts), int(sample_rate))

    @modal.asgi_app()
    def web(self):
        from fastapi import FastAPI, Header, Request
        from fastapi.responses import JSONResponse, Response

        api = FastAPI(title="voice-qwen", docs_url=None, redoc_url=None)

        @api.get("/health")
        def health():
            return {"status": "ok", "service": "voice-qwen", "model": MODEL_ID,
                    "voice": "pt_BR-faber-medium (clone)", "cache_entries": len(self.cache)}

        @api.post("/tts")
        async def tts(request: Request, authorization: str | None = Header(default=None)):
            token = os.environ.get("VOICE_SERVICE_TOKEN") or None
            if not token:
                return JSONResponse({"error": "VOICE_SERVICE_TOKEN não configurado no servidor"},
                                    status_code=503)
            if not check_bearer(authorization, token):
                return JSONResponse({"error": "não autorizado"}, status_code=401)
            try:
                payload = await request.json()
            except Exception:
                return JSONResponse({"error": "JSON inválido"}, status_code=400)
            text = payload.get("text") if isinstance(payload, dict) else None
            if not isinstance(text, str) or not text.strip():
                return JSONResponse(
                    {"error": "campo 'text' é obrigatório e não pode ser vazio"}, status_code=400)
            if len(text) > self.max_text_chars:
                return JSONResponse(
                    {"error": f"texto passa de {self.max_text_chars} caracteres"}, status_code=413)
            key = AudioCache.key_for(text)
            cached = self.cache.get(key)
            if cached is not None:
                return Response(cached, media_type="audio/wav",
                                headers={"X-Cache": "HIT",
                                         "Cache-Control": "private, max-age=86400"})
            try:
                wav = self._synthesize(text)
            except Exception:
                import logging
                logging.getLogger("voice-qwen").exception(
                    "falha na síntese (%d caracteres)", len(text))
                return JSONResponse({"error": "falha ao gerar o áudio"}, status_code=500)
            self.cache.put(key, wav)
            return Response(wav, media_type="audio/wav",
                            headers={"X-Cache": "MISS",
                                     "Cache-Control": "private, max-age=86400"})

        return api


@app.function(image=image, gpu="L4", volumes={DATA_DIR: volume}, secrets=[secret],
              timeout=1800)
def warmup() -> str:
    """Baixa os pesos pro Volume uma vez: modal run modal_app.py::warmup"""
    import torch
    from qwen_tts import Qwen3TTSModel

    Qwen3TTSModel.from_pretrained(MODEL_ID, device_map="cuda:0", dtype=torch.bfloat16,
                                  attn_implementation="sdpa")
    ref_audio, ref_text = _reference()  # valida a referência já no setup
    volume.commit()
    return f"pesos de {MODEL_ID} no Volume; referência ok ({ref_audio}, {len(ref_text)} chars)"
