# voice-faber — voz do Bino no Cloud Run (Piper pt_BR-faber-medium)

Serviço HTTP pequeno que transforma texto em áudio WAV com a voz **faber**
(português brasileiro, masculina) usando o motor **Piper** rodando em CPU.
Sem GPU, sem custo por caractere: paga só o tempo do container no
**Google Cloud Run**, e ele desliga sozinho quando ninguém usa.

> **Nada aqui contrata nada sozinho.** Este README é o passo a passo pra
> quando o Daniel decidir criar a conta e fazer o deploy. Até lá, o código
> fica parado no repositório.

## Contrato da API

| Rota | Método | Autenticação | Resposta |
| --- | --- | --- | --- |
| `/health` | GET | nenhuma | JSON `{"status":"ok", ...}` |
| `/tts` | POST | `Authorization: Bearer <VOICE_SERVICE_TOKEN>` | `audio/wav` PCM16 mono 22.050 Hz |

```sh
curl -X POST "https://SEU-SERVICO.run.app/tts" \
  -H "Authorization: Bearer $VOICE_SERVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text": "Opa, e aí? Bora conferir o frete de hoje."}' \
  -o fala.wav
```

- Corpo: `{"text": "..."}` — até 2.000 caracteres (configurável).
- Texto longo é dividido em frases com **pausas naturais** entre elas
  (frase 350 ms, reticências 500 ms, parágrafo 600 ms, vírgula 160 ms).
- **Cache em memória** por hash do texto: a mesma frase repetida volta na
  hora, sem sintetizar de novo (header `X-Cache: HIT`). O cache zera quando
  o container desliga — é de propósito, não é armazenamento.
- Sem `VOICE_SERVICE_TOKEN` configurado, o `/tts` responde **503** (falha
  fechado: nunca fica aberto por esquecimento).

## Licença da voz (importante)

A voz `pt_BR-faber-medium` já existiu em duas versões com o **mesmo nome**:

- **Antiga**: fine-tuned da voz *lessac* — licença **não** serve pra uso
  comercial.
- **Atual**: fine-tuned de **hifi_tts_92** (dataset Hi-Fi TTS, **CC BY 4.0**),
  e o dataset do próprio faber é **CC0**.

Por isso o `Dockerfile` baixa o modelo da revisão `main` do
`rhasspy/piper-voices` no Hugging Face **durante o build** (o modelo não vai
pro Git) e **aborta o build** se o `MODEL_CARD` baixado não mencionar a base
`hifi_tts_92`. Se um dia esse erro aparecer, é sinal de que a fonte mudou —
não ignore, investigue antes de publicar.

Atribuições que precisam acompanhar o produto: voz faber (CC0, OHF-Voice
voice-datasets), base Hi-Fi TTS reader 92 (CC BY 4.0) e motor Piper
(GPL-3.0, OHF-Voice/piper1-gpl — o serviço roda isolado, como processo
separado, justamente pra não misturar licenças com o app).

## Rodar e testar local (sem conta nenhuma)

Testes unitários — não baixam modelo nem usam rede:

```sh
cd services/voice-faber
python3 -m unittest discover -s tests -v
```

Serviço completo via Docker (baixa o modelo no build, ~63 MB):

```sh
cd services/voice-faber
docker build -t voice-faber .
docker run --rm -p 8080:8080 -e VOICE_SERVICE_TOKEN=teste-local voice-faber
# em outro terminal:
curl http://127.0.0.1:8080/health
curl -X POST http://127.0.0.1:8080/tts \
  -H "Authorization: Bearer teste-local" \
  -H "Content-Type: application/json" \
  -d '{"text": "Fala, motorista. Tudo certo por aí?"}' -o fala.wav
```

## Deploy no Google Cloud Run — cliques exatos

### 1. Criar a conta e o faturamento (só quando o Daniel decidir)

1. Acesse <https://console.cloud.google.com> e entre com a conta Google.
2. Se aparecer o banner de boas-vindas, clique em **"Ativar"** / **"Começar
   gratuitamente"** e aceite os termos.
3. O Google pede um **cartão de crédito** mesmo no período gratuito (é
   verificação de identidade; o crédito inicial cobre o teste). Preencha
   país **Brasil**, tipo de conta **Individual**, nome, endereço e o cartão,
   e clique em **"Iniciar avaliação gratuita"**. Sem esse passo o Cloud Run
   não libera deploy — mas **não faça isso sem decidir**: cartão cadastrado
   é compromisso, mesmo com crédito.
4. No topo da página, clique no seletor de projeto → **"Novo projeto"** →
   nome `space-truck` → **"Criar"**. Confira se o projeto novo ficou
   selecionado no topo.

### 2. Travar o gasto antes de qualquer deploy

1. Menu ☰ → **Faturamento** → **Orçamentos e alertas** → **"Criar orçamento"**.
2. Nome `teto-voz`, valor pequeno (ex.: **R$ 50/mês**), alertas em 50%,
   90% e 100% pro seu e-mail → **"Concluir"**.
   Orçamento **avisa**, não bloqueia sozinho — o teto de verdade aqui é
   `--max-instances` no deploy (passo 5) e o container desligar sem uso.

### 3. Ativar as APIs

1. Menu ☰ → **APIs e serviços** → **Biblioteca**.
2. Busque e clique em **"Ativar"** em cada uma: **Cloud Run Admin API**,
   **Artifact Registry API**, **Cloud Build API**, **Secret Manager API**.
   (Se o deploy reclamar de alguma, ele mesmo mostra o link de ativação.)

### 4. Guardar o token no Secret Manager

1. Gere o token na sua máquina: `openssl rand -hex 32` (guarde o valor —
   é o mesmo que a função do Bino vai usar pra chamar este serviço).
2. Menu ☰ → **Segurança** → **Secret Manager** → **"Criar secret"**.
3. Nome: `voice-service-token`. Valor: cole o token. → **"Criar secret"**.
4. Abra o secret criado → aba **Permissões** → **"Conceder acesso"** →
   principal: a conta de serviço padrão do Cloud Run
   (`NUMERO-DO-PROJETO-compute@developer.gserviceaccount.com`) → papel
   **"Acessor de secrets do Secret Manager"** → **"Salvar"**.

### 5. Instalar o gcloud e publicar

1. Instale o Google Cloud CLI: <https://cloud.google.com/sdk/docs/install>
   (no Android, o caminho é o **Cloud Shell**: ícone `>_` no topo do
   console — já vem com gcloud e Docker, sem instalar nada).
2. Autentique e escolha o projeto:

   ```sh
   gcloud auth login
   gcloud config set project space-truck   # ID real do projeto criado
   ```

3. Da raiz do repositório, publique **só esta pasta**:

   ```sh
   cd services/voice-faber
   gcloud run deploy voice-faber \
     --source . \
     --region southamerica-east1 \
     --allow-unauthenticated \
     --memory 1Gi --cpu 1 \
     --min-instances 0 --max-instances 2 --concurrency 4 \
     --set-secrets VOICE_SERVICE_TOKEN=voice-service-token:latest
   ```

   - `--allow-unauthenticated` é de propósito: quem barra estranho é o
     **Bearer token dentro do app** (a função do Bino chama com o token;
     sem ele, 401). A alternativa (IAM do Google) exigiria token OAuth do
     Google em cada chamada, o que a Edge Function não tem.
   - `--min-instances 0`: sem uso, **custo zero**; a 1ª fala depois de um
     tempo parado espera o container acordar (cold start de alguns segundos).
   - `--max-instances 2`: teto duro de gasto e de abuso.
   - Região `southamerica-east1` = São Paulo, menor latência pro Brasil.
4. O comando termina imprimindo a URL `https://voice-faber-XXXX.run.app`.
   Teste:

   ```sh
   curl https://voice-faber-XXXX.run.app/health
   curl -X POST https://voice-faber-XXXX.run.app/tts \
     -H "Authorization: Bearer $VOICE_SERVICE_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"text": "Opa, e aí? Teste da voz do Bino."}' -o fala.wav
   ```

### 6. Ligar no Bino (depois, fora deste serviço)

A função do Bino passa a chamar `POST {URL}/tts` com o header Bearer e
recebe o WAV pronto. Este serviço não conhece o app nem o Supabase — só
texto entra, áudio sai. O serviço irmão `services/voice-qwen` fala o
**mesmo contrato**, então trocar um pelo outro é trocar URL + token.

## Variáveis de ambiente

| Variável | Padrão | Pra quê |
| --- | --- | --- |
| `VOICE_SERVICE_TOKEN` | — (obrigatória) | Token Bearer do `/tts` |
| `PORT` | `8080` | Porta (o Cloud Run injeta) |
| `MAX_TEXT_CHARS` | `2000` | Teto de caracteres por requisição |
| `CACHE_MAX_ENTRIES` | `128` | Frases guardadas no cache |
| `CACHE_MAX_MB` | `64` | Teto de memória do cache |
| `PIPER_MODEL_PATH` | `/app/voices/pt_BR-faber-medium.onnx` | Caminho do modelo |

## Arquivos

- `app.py` — servidor HTTP só com biblioteca padrão + sintetizador Piper
  (import preguiçoso: testar não baixa modelo).
- `Dockerfile` — baixa a voz no build e confere o `MODEL_CARD`.
- `requirements.txt` — só `piper-tts==1.9.2` (fixado).
- `tests/test_app.py` — chunk/pausas, cache, auth, WAV e HTTP de ponta a
  ponta com sintetizador falso.
