# Voz do Bino por plano (18/12/2026)

Decisão do Daniel: Fenrir/Gemini TTS fora (custo por fala comia o
plano barato). Qualidade da voz sobe conforme o plano, custo perto
de zero.

| Plano | Voz | Onde roda | Limite Ouvir/dia |
|---|---|---|---|
| Grátis | faber (Piper `pt_BR-faber-medium`) | Cloud Run CPU São Paulo | 10 |
| Orbit | faber | Cloud Run CPU São Paulo | 60 |
| Command | Qwen3-TTS 1.7B-Base clonando a faber | Modal GPU L4 | 120 |

- Serviço faber: `services/voice-faber/` (deploy no README dele).
- Serviço Qwen: `services/voice-qwen/` (deploy no README dele).
- Roteamento: função `bino` (`resolveVoicePlan`,
  `voiceProviderOrder`, `synthesizeSpeech`). Ainda não há tabela de
  planos; até ela existir, a flag é `BINO_VOICE_COMMAND_USER_IDS` /
  `BINO_VOICE_ORBIT_USER_IDS` (user_ids separados por vírgula) e
  `BINO_VOICE_FORCE_PLAN` pra teste.
- Fallback: Command sem GPU cai pra faber; faber fora devolve erro
  honesto e o app avisa. Nunca voz paga escondida.
- Cache: frase repetida não gera de novo (cache curto em memória na
  função e LRU em cada serviço).
- Frases de espera embutidas regeradas na faber
  (`src/lib/binoVozEspera.ts`).
- Licenças: faber dataset CC0 + base `hifi_tts_92` CC BY 4.0
  (crédito ao Hi-Fi TTS na página de licenças do app — pendente);
  Qwen3-TTS Apache 2.0.

## O que falta pra ligar em produção (cliques do Daniel)

Nada contratado ainda. Sem os serviços no ar e as variáveis
`BINO_FABER_TTS_URL/TOKEN` e `BINO_QWEN_TTS_URL/TOKEN` na função
`bino`, a voz devolve `voz_configuracao` — por isso **não redeployar
a função antes dos serviços existirem**.

1. Google Cloud: criar conta/projeto (pede cartão, cota grátis cobre
   o começo), ativar Cloud Run + Secret Manager, deploy do
   `services/voice-faber` (passo a passo no README).
2. Modal: criar conta, Settings → Billing → cartão + limite de gasto,
   deploy do `services/voice-qwen` (passo a passo no README).
3. Supabase: cadastrar as 4 variáveis acima + listas de user_ids por
   plano nos secrets da função `bino` e redeployar a função.
