# voice-faber — Piper pt_BR-faber-medium, pronto pro Cloud Run.
# O modelo é baixado NESTE build (não vai pro Git) e o build FALHA se o
# MODEL_CARD não confirmar a base hifi_tts_92 (versão com licença comercial
# limpa; a antiga, base lessac, não serve).
FROM python:3.12-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8080 \
    PIPER_MODEL_PATH=/app/voices/pt_BR-faber-medium.onnx

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py .

# Revisão "main" de propósito: é nela que está a voz retreinada sobre
# hifi_tts_92. Não fixar em tag antiga (v1.0.0 = base lessac).
ARG PIPER_VOICES_REVISION=main
ARG VOICE_BASE_URL=https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/pt/pt_BR/faber/medium
RUN mkdir -p /app/voices \
    && python3 -c "\
import urllib.request; \
base='${VOICE_BASE_URL}'; \
[urllib.request.urlretrieve(f'{base}/{name}', f'/app/voices/{name}') \
 for name in ('pt_BR-faber-medium.onnx', 'pt_BR-faber-medium.onnx.json', 'MODEL_CARD')]" \
    && python3 -c "from app import assert_model_card; assert_model_card('/app/voices/MODEL_CARD')" \
    && python3 -c "\
import json, os; \
cfg = json.load(open('/app/voices/pt_BR-faber-medium.onnx.json')); \
assert cfg['audio']['sample_rate'] == 22050, cfg['audio']; \
assert os.path.getsize('/app/voices/pt_BR-faber-medium.onnx') > 10_000_000, 'onnx pequeno demais, download quebrado'" \
    && cat /app/voices/MODEL_CARD

RUN useradd --system --no-create-home appuser && chown -R appuser /app
USER appuser

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD python3 -c "import os,urllib.request; urllib.request.urlopen(f\"http://127.0.0.1:{os.environ.get('PORT','8080')}/health\", timeout=4)"

CMD ["python3", "app.py"]
