"""Testes unitários do voice-faber — sem baixar modelo, sem rede externa.

Rodar de dentro de services/voice-faber:
    python3 -m unittest discover -s tests -v
"""

import io
import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
import wave

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import app  # noqa: E402


class FakeSynthesizer:
    """Devolve 100 ms de PCM16 'falado' por trecho e conta as chamadas."""

    loaded = True

    def __init__(self, sample_rate=22050):
        self.sample_rate = sample_rate
        self.calls = []

    def __call__(self, text):
        self.calls.append(text)
        frames = self.sample_rate // 10
        return b"\x01\x00" * frames, self.sample_rate


class ChunkTextTest(unittest.TestCase):
    def test_frases_viram_trechos_com_pausa(self):
        chunks = app.chunk_text("Opa, e aí? Tudo certo por aqui. Bora rodar!")
        self.assertEqual([c.text for c in chunks],
                         ["Opa, e aí?", "Tudo certo por aqui.", "Bora rodar!"])
        self.assertEqual(chunks[0].pause_after_ms, 350)
        self.assertEqual(chunks[-1].pause_after_ms, 0)  # sem silêncio no fim

    def test_paragrafo_pausa_maior_e_reticencias(self):
        chunks = app.chunk_text("Espera um pouco...\n\nAgora sim, pode ir.")
        self.assertEqual(chunks[0].pause_after_ms, 600)  # fim de parágrafo
        chunks = app.chunk_text("Espera um pouco... Agora sim.")
        self.assertEqual(chunks[0].pause_after_ms, 500)

    def test_abreviatura_e_decimal_nao_quebram_frase(self):
        chunks = app.chunk_text("O Sr. Silva pagou R$ 1.500,00 no frete. Chegou hoje.")
        self.assertEqual(len(chunks), 2)
        self.assertIn("Sr. Silva", chunks[0].text)

    def test_texto_longo_quebra_em_virgula_e_respeita_limite(self):
        texto = ("O caminhão saiu de Osório bem cedo, pegou a BR-101 com pista livre, "
                 "parou pra abastecer no posto de sempre, conferiu o óleo e os pneus, "
                 "e seguiu viagem rumo a São Paulo sem nenhum imprevisto no caminho.")
        chunks = app.chunk_text(texto, max_chars=80)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(c.text) <= 80 for c in chunks))
        self.assertTrue(all(c.pause_after_ms > 0 for c in chunks[:-1]))

    def test_texto_vazio(self):
        self.assertEqual(app.chunk_text("   \n\n  "), [])


class CacheTest(unittest.TestCase):
    def test_hit_miss_e_chave_por_hash(self):
        cache = app.AudioCache(max_entries=2)
        key = app.AudioCache.key_for("Opa, e aí?")
        self.assertIsNone(cache.get(key))
        cache.put(key, b"wav")
        self.assertEqual(cache.get(key), b"wav")
        self.assertEqual((cache.hits, cache.misses), (1, 1))
        # Espaços extras normalizam pra mesma chave.
        self.assertEqual(app.AudioCache.key_for("Opa,   e aí?"), key)

    def test_eviccao_lru(self):
        cache = app.AudioCache(max_entries=2)
        for nome in ("a", "b", "c"):
            cache.put(app.AudioCache.key_for(nome), nome.encode())
        self.assertEqual(len(cache), 2)
        self.assertIsNone(cache.get(app.AudioCache.key_for("a")))

    def test_sintese_repetida_vem_do_cache(self):
        synth = FakeSynthesizer()
        cache = app.AudioCache()
        wav1, hit1 = app.synthesize_text("Fala, motorista.", synth, cache)
        wav2, hit2 = app.synthesize_text("Fala, motorista.", synth, cache)
        self.assertFalse(hit1)
        self.assertTrue(hit2)
        self.assertEqual(wav1, wav2)
        self.assertEqual(len(synth.calls), 1)  # sintetizou uma vez só


class AuthTest(unittest.TestCase):
    def test_bearer_valido_e_invalido(self):
        self.assertTrue(app.check_bearer("Bearer segredo", "segredo"))
        self.assertTrue(app.check_bearer("bearer segredo", "segredo"))
        self.assertFalse(app.check_bearer("Bearer errado", "segredo"))
        self.assertFalse(app.check_bearer("segredo", "segredo"))
        self.assertFalse(app.check_bearer(None, "segredo"))
        self.assertFalse(app.check_bearer("Bearer ", "segredo"))

    def test_sem_token_configurado_falha_fechado(self):
        self.assertFalse(app.check_bearer("Bearer qualquer", None))
        self.assertFalse(app.check_bearer("Bearer qualquer", ""))


class WavTest(unittest.TestCase):
    def test_wav_pcm16_mono_com_pausas(self):
        synth = FakeSynthesizer()
        wav_bytes, _ = app.synthesize_text("Um. Dois.", synth, app.AudioCache())
        with wave.open(io.BytesIO(wav_bytes), "rb") as wav:
            self.assertEqual(wav.getnchannels(), 1)
            self.assertEqual(wav.getsampwidth(), 2)
            self.assertEqual(wav.getframerate(), 22050)
            # 2 trechos de 100 ms + 350 ms de pausa entre eles
            esperado = int(22050 * 0.1) * 2 + int(22050 * 0.35)
            self.assertEqual(wav.getnframes(), esperado)

    def test_model_card_exige_base_hifi(self):
        self.assertTrue(app.model_card_ok("Finetuned from hifi_tts_92 voice."))
        self.assertFalse(app.model_card_ok("Finetuned from lessac voice."))


class HttpTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.synth = FakeSynthesizer()
        cls.server = app.create_server("127.0.0.1", 0, cls.synth, app.AudioCache(),
                                       token="token-de-teste")
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def _request(self, method, path, body=None, token=None):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", method=method)
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            req.add_header("Content-Type", "application/json")
        if token is not None:
            req.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(req, data=data, timeout=5) as resp:
                return resp.status, dict(resp.headers), resp.read()
        except urllib.error.HTTPError as err:
            return err.code, dict(err.headers), err.read()

    def test_health_sem_autenticacao(self):
        status, _, body = self._request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["voice"], "pt_BR-faber-medium")

    def test_tts_exige_token(self):
        status, _, _ = self._request("POST", "/tts", {"text": "Opa."})
        self.assertEqual(status, 401)
        status, _, _ = self._request("POST", "/tts", {"text": "Opa."}, token="errado")
        self.assertEqual(status, 401)

    def test_tts_devolve_wav_e_cacheia(self):
        status, headers, body = self._request(
            "POST", "/tts", {"text": "Boa viagem, motorista."}, token="token-de-teste")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "audio/wav")
        self.assertEqual(headers["X-Cache"], "MISS")
        self.assertTrue(body.startswith(b"RIFF"))
        status, headers, body2 = self._request(
            "POST", "/tts", {"text": "Boa viagem, motorista."}, token="token-de-teste")
        self.assertEqual(headers["X-Cache"], "HIT")
        self.assertEqual(body, body2)

    def test_tts_texto_vazio_400(self):
        status, _, _ = self._request("POST", "/tts", {"text": "  "}, token="token-de-teste")
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main()
