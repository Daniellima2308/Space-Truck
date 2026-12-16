# Habilidades do Bino

Desenho das habilidades do Bino no Space-Truck: o usuário que só usa a IA
resolve tudo falando com o Bino, sem precisar caçar tela. Abrir viagem,
lançar despesa/abastecimento/frete e ver o resumo da viagem já funcionam
pela conversa; o restante do catálogo está desenhado para entrar depois
sem retrabalho.

A implementação vive na Edge Function `bino`
(`supabase/functions/bino/index.ts`), no catálogo exportado `BINO_SKILLS`.
Este documento é a referência do desenho: princípio, contrato, validação,
idempotência, log, limites e como adicionar uma habilidade nova.

## Princípio: o modelo propõe, o app decide

Nenhuma habilidade grava nada porque o modelo "quis". Quem propõe é o
parser determinístico (hoje) ou o modelo (quando uma habilidade precisar
dele); quem valida, autoriza e executa é sempre o servidor, com o JWT do
próprio usuário e a RLS mandando — nunca service role, nunca dado de
outro usuário.

Isso vale para os dois tipos de habilidade:

- **Leitura** (`kind: "leitura"`): lê dado real do usuário e devolve
  número calculado no servidor. Não pede confirmação, mas também nunca
  inventa: sem dado, o campo vai `null` ou a fala diz que não achou.
- **Escrita** (`kind: "escrita"`): sempre em duas fases, com confirmação
  do usuário no cartão antes de qualquer gravação.

Dado pessoal não entra em habilidade: placa, CPF, telefone e e-mail
nunca são buscados, mostrados nem gravados por esse caminho. Veículo é
identificado por marca, modelo e ano.

## As duas fases da escrita: preparar → confirmar

1. **Preparar.** Na conversa, o Bino monta a proposta e a resposta do
   chat traz o cartão. Para abrir viagem:

   ```json
   {
     "skillProposal": {
       "name": "abrir_viagem",
       "idempotencyKey": "uuid",
       "vehicleId": "uuid",
       "vehicleLabel": "Scania R450 2021"
     }
   }
   ```

   Nada foi gravado ainda. A fala do Bino nunca diz que já fez: ela pede
   para conferir e confirmar no cartão.

2. **Confirmar.** O app devolve o cartão na action
   `confirmar_habilidade`. O servidor valida tudo de novo (ver abaixo),
   grava e responde `{ ok: true, record: { table: "trips", id } }`.
   Repetição da mesma confirmação devolve o mesmo sucesso com
   `alreadySaved: true`. Erro devolve
   `{ ok: false, reason, reasonCode }`, com `reason` em pt-BR simples
   para mostrar na tela e `reasonCode` estável para o app tratar.

3. **Desfazer.** Toda escrita confirmada tem desfazer genérico: a action
   `desfazer_habilidade` com `{ record: { table: "trips", id } }`.
   Desfazer é idempotente (repetir devolve `alreadyUndone: true`) e tem
   trava própria por habilidade: abrir viagem só desfaz se a viagem
   estiver aberta e **sem nenhum lançamento** dentro (frete, despesa ou
   abastecimento). Com lançamento, a resposta é 409 com
   `reasonCode: "viagem_com_lancamentos"` e nada é apagado — apagar a
   viagem cascatearia nos lançamentos, e isso nunca acontece pelo
   desfazer. Conferir e apagar é uma transação só (RPC
   `bino_undo_open_trip`, abaixo): lançamento simultâneo serializa com
   o desfazer e nunca entra para ser apagado em cascata.

Os lançamentos (despesa, abastecimento, frete) já seguiam esse desenho
com `proposal` + `confirmar_lancamento`/`desfazer_lancamento`; as
habilidades novas usam o mesmo formato com `skillProposal` +
`confirmar_habilidade`/`desfazer_habilidade`, para o cliente ter um
cartão e um desfazer genéricos.

## Validação no servidor

O cartão que volta do cliente não é confiável. Na confirmação, o
servidor confere, nesta ordem:

1. **Schema estrito**: só os campos do contrato, nome de habilidade
   conhecido, uuids válidos, rótulo curto e sem dado pessoal. Campo
   desconhecido ou uuid torto é recusado com
   `reasonCode: "habilidade_invalida"`.
2. **Repetição idempotente**: se já existe registro com a
   `idempotencyKey` e ele é do usuário e do mesmo alvo, devolve
   `alreadySaved` antes de qualquer outra trava — é a confirmação cuja
   resposta se perdeu na rede. Mesma chave com alvo diferente é
   conflito (409, `conflito_habilidade`).
3. **Posse**: o alvo (caminhão, viagem) precisa existir e ser do
   usuário. O rótulo usado no log sai da linha real do banco, nunca do
   texto que veio no cartão.
4. **Regra da habilidade**: por exemplo, abrir viagem recusa veículo que
   já tem viagem aberta (409, `veiculo_com_viagem_aberta`).
5. **Gravação** transacional via RPC com o JWT do usuário
   (`SECURITY INVOKER`, RLS mandando), com o `idempotencyKey` virando o
   `id` do registro. Abrir viagem é o RPC `bino_open_trip`: ele
   serializa confirmações do mesmo veículo
   (`pg_advisory_xact_lock` de usuário+veículo, veículo travado
   `FOR UPDATE`) e confere repetição idempotente, posse e ausência de
   viagem aberta dentro da mesma transação que insere — dois cartões
   diferentes para o mesmo veículo não abrem duas viagens. Os outcomes
   (`inserted`, `already_saved`, `vehicle_not_found`, `vehicle_busy`,
   `conflict`) viram os mesmos `reasonCode`/HTTP de sempre na função.
   Desfazer é o RPC `bino_undo_open_trip`: trava a linha da viagem
   (mesmo lock do `bino_confirm_launch`), confere aberta e sem
   lançamentos e apaga na mesma transação; outcomes `undone`,
   `already_undone`, `trip_not_open` e `has_launches`. Os dois RPCs
   nascem na migration `20261216093000_bino_habilidades_rpc.sql`, que
   aplica **antes** do deploy da função: sem o RPC em produção, a
   resposta é 502 honesto — nunca fallback silencioso para o
   check-then-insert/delete inseguro.

## Idempotência

Toda proposta de escrita nasce com um `idempotencyKey` (uuid) que vira o
`id` do registro gravado. Confirmar duas vezes — toque duplo, retry de
rede, resposta perdida — grava uma vez só: a segunda confirmação
encontra o registro e devolve `alreadySaved`. Desfazer segue a mesma
ideia: desfazer o que já foi desfeito é sucesso, não erro preso no
cartão.

## Log de auditoria

Cada escrita confirmada ou desfeita grava uma linha em
`bino_action_log` (usuário, ação, tabela, id do registro e um resumo
curto sanitizado), para auditoria e para o usuário poder ver o que o
Bino fez na conta dele. A escrita do log é **best effort**: se ela
falhar, a ação do usuário não falha junto.

A migration `20261216091500_bino_action_log_habilidades.sql` (nesta
mesma entrega) amplia os CHECKs do log para as ações novas
(`abrir_viagem`, `desfazer_habilidade`) e a tabela `trips`, então o
log dessas ações grava de verdade assim que ela aplica — continua
best effort: falha de log nunca derruba a ação do usuário.

## Limites

- A conversa continua no limite diário do chat que já existe
  (`BINO_DAILY_LIMIT_CHAT`). Resposta determinística de texto (cartão
  montado, pergunta de escolha, resumo) não consome o limite do dia;
  áudio consome a transcrição, como já era.
- Confirmar e desfazer são ações, não conversa: exigem o mesmo JWT,
  mas não consomem o limite diário — o usuário nunca fica impedido de
  confirmar ou desfazer por ter falado muito naquele dia.
- Futuro, com plano pago: o limite passa a ser por plano e contado no
  servidor (nunca só no cliente), podendo pesar leitura e escrita de
  forma diferente — leitura é barata e pode ser generosa; escrita com
  confirmação é a que entrega valor e a que precisa de trava contra
  abuso. A contagem deve nascer junto da primeira habilidade cobrada,
  não depois.

## Catálogo

Fonte da verdade no código: `BINO_SKILLS` em
`supabase/functions/bino/index.ts`. Cada habilidade declara nome,
descrição em pt-BR, tipo (`leitura`/`escrita`), se exige confirmação,
parâmetros, status (`ativa`/`depois`) e risco
(`baixo`/`medio`/`alto`). Escrita sempre exige confirmação; leitura,
nunca.

| Habilidade | Tipo | Confirma | Status | Risco | O que faz |
| --- | --- | --- | --- | --- | --- |
| `lancar_despesa` | escrita | sim | ativa | medio | Lançar despesa na viagem aberta (pedágio, comida, hotel...) |
| `lancar_abastecimento` | escrita | sim | ativa | medio | Lançar abastecimento por texto, áudio ou foto da notinha |
| `lancar_frete` | escrita | sim | ativa | medio | Lançar frete com origem, destino e valor |
| `abrir_viagem` | escrita | sim | ativa | medio | Abrir viagem nova num caminhão cadastrado, pela conversa |
| `resumo_viagem` | leitura | não | ativa | baixo | Resumo visual da viagem aberta: totais, saldo e média |
| `fechar_viagem` | escrita | sim | depois | alto | Encerrar a viagem aberta, com resumo final antes de confirmar |
| `consultar_media_nivel` | leitura | não | depois | baixo | Média de consumo (km/litro) e nível estimado do tanque |
| `manutencao` | escrita | sim | depois | medio | Ver vencimentos de manutenção e lançar o serviço feito |
| `veiculos` | escrita | sim | depois | medio | Ver caminhões cadastrados e cadastrar um novo pela conversa |
| `space_px` | escrita | sim | depois | alto | Participar do Space PX pela conversa, com confirmação antes de postar |

Risco alto é o que é difícil de desfazer ou expõe o usuário
(encerrar viagem, postar na comunidade): essas habilidades, quando
entrarem, precisam de cartão com o efeito bem explícito e, se possível,
desfazer ou janela de arrependimento.

## Abrir viagem pela conversa

Intenção determinística, sem LLM, na fala real (texto ou áudio
transcrito): "abre uma viagem", "inicia uma viagem pra mim", "quero
abrir viagem", "começa uma viagem nova". Pergunta de como fazer ("como
abro uma viagem?") e negação ("não quero abrir viagem") não disparam —
quem responde é o cérebro, já sabendo oferecer o pedido pela conversa.

O servidor lê os veículos do usuário (limite 20, sem placa) e as viagens
abertas dele, e decide:

- **Sem caminhão cadastrado**: orienta cadastrar em
  Ferramentas → Veículos, sem cartão. Nunca inventa veículo.
- **Um caminhão livre**: cartão direto para esse caminhão.
- **Caminhão citado pelo nome** ("abre uma viagem no Volvo"): cartão
  direto se ele estiver livre; se já tiver viagem aberta, avisa e não
  monta cartão.
- **Todos com viagem aberta**: avisa que já tem viagem aberta (no único
  caminhão, diz em qual) e não monta cartão.
- **Vários livres**: pergunta qual, com lista numerada
  ("1) Marca Modelo Ano"). A resposta seguinte — número ("2"), ordinal
  ("o segundo") ou nome/modelo ("o Volvo", "FH") — monta o cartão. O
  estado é reconstruído do histórico da conversa (a lista está na
  própria fala do Bino), sem guardar nada novo no servidor, igual à
  coleta guiada de lançamento. "Cancela" / "deixa pra lá" encerra sem
  abrir nada. Resposta que não casa com a lista repete a pergunta uma
  vez, de forma curta; se não casar de novo, o Bino desiste sem chutar
  caminhão e orienta pedir de novo. Nome ambíguo (dois caminhões do
  mesmo modelo) nunca é chutado.

A confirmação chama o RPC transacional `bino_open_trip`
(`p_id = idempotencyKey`, `p_vehicle_id`), que confere veículo do
usuário e ausência de viagem aberta naquele veículo e insere em
`trips` na mesma transação, serializando confirmações simultâneas do
mesmo veículo.

## Resumo visual da viagem

Intenções determinísticas: "como tá indo", "como está a viagem",
"resumo da viagem", "quanto já gastei", "quanto já ganhei", "saldo da
viagem", "me mostra o resumo". Pergunta específica ("quanto gastei de
pedágio ontem?", "com pedágio", "no posto", "em comida", "pra
comida" — preposição com ou sem artigo) não é resumo: segue para o
cérebro com o bloco de dados reais.

A resposta traz `summary` calculado dos dados reais já lidos
(`fetchUserData`) e uma fala curta em primeira pessoa, sem repetir os
números — quem mostra número é o cartão:

```json
{
  "summary": {
    "tripLabel": "Osório → São Paulo",
    "freightsCount": 1,
    "freightsTotal": 5000,
    "commissionsTotal": 850,
    "expensesCount": 1,
    "expensesTotal": 200,
    "fuelingsCount": 1,
    "fuelingsTotal": 500,
    "litersTotal": 100,
    "balance": 3450,
    "averageKmPerLiter": 10,
    "distanceKm": 1000
  }
}
```

Contas, as mesmas do bloco de dados que o cérebro já usava:

- `balance` = fretes − comissões − despesas − abastecimentos (mesma conta do saldo da tela da viagem, sem gastos pessoais, que este recorte não lê). No abastecimento, o
  rateio manda: vale o `allocated_value` quando existe, senão o
  `total_value`.
- `distanceKm` = soma dos trechos positivos `km_final − km_initial` dos
  fretes; sem trecho válido, a distância estimada da viagem; sem
  nenhuma das duas, `null`.
- `averageKmPerLiter` é a mesma regra do app
  (`getWeightedTripAverageConsumption` em `src/lib/fueling.ts`):
  médias válidas **gravadas** nos abastecimentos (`average > 0`, de
  tanque cheio, com litros), ponderadas pelos litros desses
  abastecimentos. Nunca é distância dividida por litros comprados —
  a distância pode ser estimada e litros comprados não são litros
  consumidos, então essa conta inventaria média. Sem média válida
  gravada, `null`; `distanceKm` continua só informativo.

Sem viagem aberta, não há `summary`: a fala diz que não achou viagem
aberta e oferece abrir pela conversa. Falha de leitura também não vira
resumo zerado: o Bino diz que não conseguiu ler e pede para tentar de
novo.

## Precedência entre fluxos da conversa

A conversa tem vários fluxos determinísticos; a ordem é esta, da maior
para a menor:

1. **Comando do próprio chat** (cancelar envio guardado, reenviar).
2. **Escolha de caminhão pendente**: resposta, cancelamento ou repetir
   o pedido de abrir viagem ficam na habilidade.
3. **Intenção explícita de habilidade nova** (abrir viagem, resumo).
4. **Coleta de lançamento em andamento**.
5. **Lançamento novo** (intenção de lançar).
6. **Cérebro** (conversa livre, com bloco de dados reais).

Decisão registrada: "abre uma viagem" no meio de uma coleta de
lançamento **não** é resposta da coleta — é pedido novo e interrompe a
coleta. Tratar a frase como resposta (valor, motivo, destino)
corromperia o lançamento; e abrir viagem exige confirmação no cartão de
qualquer jeito, então interromper não grava nada sozinho. O custo é o
rascunho do lançamento, que não fica guardado: a fala avisa que deixou
o lançamento de lado e que é só pedir de novo depois que a viagem
abrir. O mesmo vale para pedido de resumo no meio da coleta.

Intenção explícita de lançar ou de resumo abandona uma escolha de
caminhão pendente (o usuário trocou de assunto). Habilidade é só
texto/áudio: legenda de foto nunca dispara abrir viagem nem resumo — a
foto segue o caminho dela (análise e notinha).

## Como adicionar uma habilidade nova sem retrabalho

1. **Catálogo primeiro**: entrada em `BINO_SKILLS` com tipo,
   confirmação, parâmetros, status e risco — e a linha correspondente
   na tabela deste documento. Se a habilidade ainda não vai entrar,
   nasce como `status: "depois"`.
2. **Intenção determinística antes de LLM**: padrão de fala real com
   exclusão de pergunta de como fazer e de negação, igual a
   `isOpenTripIntent`/`isTripSummaryIntent`. Só chamar o modelo se a
   intenção não couber em padrão seguro — e, chamando, o modelo só
   propõe; a validação continua no servidor.
3. **Falta dado? Pergunta focada**: um pedaço por vez, estado
   reconstruído do histórico da conversa (a pergunta do Bino carrega as
   opções), cancelamento sempre aceito, repetição curta uma vez e
   desistência sem chute.
4. **Escrita = cartão + confirmar + desfazer**: proposta com
   `idempotencyKey`, validação estrita na confirmação (schema, posse,
   regra da habilidade), gravação com JWT/RLS — transacional via RPC
   `SECURITY INVOKER` quando a trava precisa valer contra confirmação
   simultânea (como `bino_open_trip`/`bino_undo_open_trip`), sem
   fallback silencioso se o RPC não existir —, desfazer idempotente
   com trava própria e log best effort. Leitura = número calculado no
   servidor, `null` no que não existe.
5. **Precedência**: encaixar a intenção na ordem acima sem sequestrar
   coleta nem escolha em andamento — pedido explícito novo interrompe
   com aviso; resposta ambígua continua no fluxo pendente.
6. **Vizinhos**: quem hoje manda o usuário para uma tela passa a
   oferecer a habilidade pela conversa (como o lançamento sem viagem
   aberta passou a oferecer "abre uma viagem").
7. **Testes**: intenções positivas e negativas, escolha/cancelamento,
   validação da confirmação, desfazer recusado quando a trava manda e
   o contrato de ponta a ponta no handler com fetch simulado, no padrão
   de `supabase/functions/bino/index.test.ts`.

## Riscos conhecidos

- **Ordem de deploy**: os RPCs `bino_open_trip`/`bino_undo_open_trip`
  (migration `20261216093000_bino_habilidades_rpc.sql`) e a ampliação
  dos CHECKs do log (`20261216091500_bino_action_log_habilidades.sql`)
  precisam aplicar antes do deploy da função. Sem o RPC em produção,
  confirmar/desfazer habilidade responde 502 honesto — por desenho,
  sem fallback para gravação sem trava transacional.
