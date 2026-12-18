# voice-qwen — voz do Bino clonada no Modal (Qwen3-TTS 1.7B-Base, GPU L4)

Serviço HTTP que fala com a **mesma voz do faber**, mas gerada pelo modelo
**Qwen3-TTS-12Hz-1.7B-Base** clonando um áudio de referência da voz
`pt_BR-faber-medium` do Piper. É a opção "voz mais natural/expressiva" —
em troca, roda em **GPU (NVIDIA L4)** na plataforma **Modal**, cobrada por
segundo de uso e desligando sozinha quando ninguém chama.

> **Nada aqui contrata nada sozinho.** Este README é o passo a passo pra
> quando o Daniel decidir criar a conta e fazer o deploy. Até lá, o código
> fica parado no repositório. O serviço irmão `services/voice-faber`
> (Piper em CPU no Cloud Run) fala o **mesmo contrato** e é o caminho
> barato/padrão; este aqui é o experimento de qualidade.

## Contrato da API (idêntico ao voice-faber)

| Rota | Método | Autenticação | Resposta |
| --- | --- | --- | --- |
| `/health` | GET | nenhuma | JSON `{"status":"ok", ...}` |
| `/tts` | POST | `Authorization: Bearer <VOICE_SERVICE_TOKEN>` | `audio/wav` PCM16 mono |

```sh
curl -X POST "https://SEU-WORKSPACE--spacetruck-voice-qwen-voiceqwen-web.modal.run/tts" \
  -H "Authorization: Bearer $VOICE_SERVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text": "Opa, e aí? Bora conferir o frete de hoje."}' \
  -o fala.wav
```

- Corpo: `{"text": "..."}` — até 2.000 caracteres (configurável).
- Texto longo é dividido em frases com **pausas naturais** (mesmos valores
  do voice-faber: frase 350 ms, reticências 500 ms, parágrafo 600 ms).
- **Cache em memória** por hash do texto (`X-Cache: HIT` na repetição);
  zera quando o container desliga.
- Sem `VOICE_SERVICE_TOKEN` no Secret, o `/tts` responde **503** (falha
  fechado). `max_containers=1` trava o gasto: nunca sobe uma 2ª GPU.

## Como a clonagem funciona

O modelo Base clona a voz a partir de **um áudio de referência curto +
a transcrição exata do que é falado nele** (modo ICL, que transfere timbre
e prosódia). Aqui a referência é a própria voz faber do Piper:

- `reference/faber.wav` — 10–20 s do faber falando (gerado pelo
  voice-faber, ver passo 4);
- `reference/faber.txt` — o texto **exatamente** como foi sintetizado.

Os dois ficam no **Volume** do Modal `spacetruck-voice-qwen` (montado em
`/data`), junto com o cache dos pesos do modelo — assim o cold start não
baixa gigabytes de novo. Alternativa sem Volume: segredos
`FABER_REF_AUDIO_B64` (WAV em base64) e `FABER_REF_TEXT` no Secret.

Licenças: Qwen3-TTS é Apache-2.0; a voz de referência faber é CC0 com base
Hi-Fi TTS CC BY 4.0 (atribuição precisa acompanhar o produto — ver README
do voice-faber).

## Versões fixadas (não subir sem testar)

Definidas na imagem dentro do `modal_app.py`: Python 3.12,
`torch==2.7.0`, `qwen-tts==0.1.1`, `transformers==4.57.3`,
`accelerate==1.12.0` (esses dois são pins duros do próprio `qwen-tts`),
`numpy==2.1.3`, `soundfile==0.12.1`, `fastapi==0.115.6`,
`huggingface-hub==0.28.1`. Modelo: `Qwen/Qwen3-TTS-12Hz-1.7B-Base`.
Atenção `sdpa` (sem flash-attn, pra instalação não quebrar).

## Deploy no Modal — cliques exatos

### 1. Criar a conta e o cartão (só quando o Daniel decidir)

1. Acesse <https://modal.com> → **"Sign up"** → entre com **GitHub** ou
   **Google** e confirme o e-mail/workspace.
2. No painel, clique no avatar/workspace (canto superior) → **Settings** →
   **Billing** → **"Add payment method"**.
3. Preencha o **cartão de crédito** e clique em **"Save"**. O Modal cobra
   por segundo de GPU/CPU usado; sem uso, sem cobrança de compute — mas
   cartão cadastrado é compromisso, **não faça sem decidir**.
4. Ainda em **Settings → Billing**, procure **spending limit / budget** e
   defina um teto mensal pequeno (ex.: **US$ 20**) como trava de segurança.

### 2. Instalar a CLI e autenticar (na sua máquina ou no Cloud Shell)

```sh
cd services/voice-qwen
pip install -r requirements.txt   # instala o pacote "modal"
modal setup                       # abre o navegador pra autorizar
modal token list                  # confere que autenticou
```

### 3. Criar o Secret com o token

1. Gere o token: `openssl rand -hex 32` (o mesmo que a função do Bino vai
   usar pra chamar o serviço).
2. Pelo painel: <https://modal.com> → **Secrets** (menu lateral) →
   **"Create secret"** → nome `spacetruck-voice-qwen` → chave
   `VOICE_SERVICE_TOKEN`, valor = o token → **"Create"**.
   Ou pela CLI, equivalente:

   ```sh
   modal secret create spacetruck-voice-qwen VOICE_SERVICE_TOKEN=SEU_TOKEN
   ```

### 4. Gerar a referência do faber e subir pro Volume

Com o voice-faber no ar (ou local via Docker), gere o áudio de referência
com uma frase variada (números, pergunta, afirmação — ajuda a clonagem):

```sh
curl -X POST "https://SEU-SERVICO.run.app/tts" \
  -H "Authorization: Bearer $VOICE_SERVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text": "Opa, e aí, motorista? Hoje o frete de Osório pra São Paulo tá pagando bem. Confere o tanque, o óleo e os pneus antes de sair, que a estrada não perdoa descuido. Bora rodar com segurança!"}' \
  -o faber.wav
printf '%s' "Opa, e aí, motorista? Hoje o frete de Osório pra São Paulo tá pagando bem. Confere o tanque, o óleo e os pneus antes de sair, que a estrada não perdoa descuido. Bora rodar com segurança!" > faber.txt
```

Suba os dois pro Volume (criado automaticamente no 1º deploy, mas dá pra
criar já):

```sh
modal volume create spacetruck-voice-qwen
modal volume put spacetruck-voice-qwen faber.wav /reference/faber.wav
modal volume put spacetruck-voice-qwen faber.txt /reference/faber.txt
modal volume ls spacetruck-voice-qwen /reference
```

### 5. Baixar os pesos uma vez e publicar

```sh
cd services/voice-qwen
modal run modal_app.py::warmup   # baixa o modelo pro Volume e valida a referência
modal deploy modal_app.py        # publica a URL permanente
```

O `modal deploy` imprime a URL do endpoint web
(`https://SEU-WORKSPACE--spacetruck-voice-qwen-voiceqwen-web.modal.run`).
Teste:

```sh
curl "https://SEU-WORKSPACE--spacetruck-voice-qwen-voiceqwen-web.modal.run/health"
curl -X POST "https://SEU-WORKSPACE--spacetruck-voice-qwen-voiceqwen-web.modal.run/tts" \
  -H "Authorization: Bearer $VOICE_SERVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text": "Opa, e aí? Teste da voz clonada do Bino."}' -o fala.wav
```

### 6. Custo e comportamento (pra decidir com olho aberto)

- GPU **L4** cobrada **por segundo** enquanto o container está de pé;
  `scaledown_window=300` desliga após **5 min** sem chamada.
- A 1ª chamada depois de parado paga o **cold start** (subir container +
  carregar o modelo da GPU) — dezenas de segundos é normal; chamadas
  seguintes, com o container quente, são rápidas.
- `max_containers=1`: fila em vez de 2ª GPU. Se um dia precisar de mais
  vazão, é decisão consciente de custo, não acidente.
- Pra desligar tudo: painel do Modal → **Apps** → `spacetruck-voice-qwen`
  → **"Stop"** (ou `modal app stop spacetruck-voice-qwen`).

### 7. Ligar no Bino (depois, fora deste serviço)

A função do Bino chama `POST {URL}/tts` com o Bearer e recebe o WAV —
igualzinho ao voice-faber. Trocar de um serviço pro outro é trocar URL +
token; nenhum dos dois conhece o app nem o Supabase.

## Variáveis (no Secret `spacetruck-voice-qwen`)

| Variável | Padrão | Pra quê |
| --- | --- | --- |
| `VOICE_SERVICE_TOKEN` | — (obrigatória) | Token Bearer do `/tts` |
| `MAX_TEXT_CHARS` | `2000` | Teto de caracteres por requisição |
| `CACHE_MAX_ENTRIES` | `128` | Frases guardadas no cache |
| `CACHE_MAX_MB` | `64` | Teto de memória do cache |
| `QWEN_LANGUAGE` | `Portuguese` | Idioma passado ao modelo |
| `FABER_REF_TEXT` | — | Transcrição da referência (alternativa ao Volume) |
| `FABER_REF_AUDIO_B64` | — | WAV de referência em base64 (alternativa ao Volume) |

## Arquivos

- `modal_app.py` — imagem com versões fixadas, classe GPU L4, Volume,
  Secret, API FastAPI com o contrato padrão e função `warmup`.
- `requirements.txt` — só o pacote `modal` pra CLI local de deploy.
- `.env.example` — lista do que vai no Secret (não é arquivo do servidor).
