# Bino — arquitetura da interação do medalhão

Desenho da interação (Daniel, 2026-12-14): clique abre o chat cheio;
deslizar pra cima abre opções rápidas da tela; deslizar pro lado abre a
caixinha de digitar/gravar; **enviar pela caixinha não abre a tela
cheia** — a conversa acontece em miniatura junto ao medalhão, e tocar
na resposta expande. Clicar e segurar (~350 ms) entra em modo
arrastar pra reposicionar o medalhão (falar por áudio fica no
microfone da caixa/chat). Abrir não abre o teclado sozinho — sem
auto-focus em nenhuma superfície; ao enviar, o teclado fecha.

## Três camadas separadas

1. **Gesto** (`src/lib/binoGestures.ts`, já existente): classifica o
   toque (clique, deslizes, segurar, arrastar) a partir de amostras
   puras de ponteiro. Não conhece UI nem conversa.
2. **Superfície** (`src/lib/binoInteraction.ts`): máquina de estados
   pura de qual superfície está visível junto ao medalhão. Não conhece
   DOM, rede nem mensagens; cada transição é testável isolada.
3. **Conversa** (`BinoChat` + `src/lib/binoChat.ts`, já existentes):
   uma única fonte de verdade — conversas, envio, fila offline, retry,
   áudio. A conversa compacta é só outra *vista* da mesma conversa
   ativa: enviar, pensar, responder, errar e tentar de novo usam
   exatamente o mesmo caminho do chat cheio, sem lógica duplicada.

## Máquina de estados da superfície

Estados: `idle` (só a bolinha, com a dica permanente de deslize),
`quick` (opções rápidas da tela), `composer` (caixinha de
digitar/gravar), `mini` (conversa compacta + caixinha aberta pra
continuar). Um estado por vez: superfícies nunca se empilham nem
brigam — era o risco dos três booleanos independentes anteriores.

| Evento | idle | quick | composer | mini |
| --- | --- | --- | --- | --- |
| `swipe-up` | quick | idle (repetir fecha) | quick | quick |
| `swipe-side` | composer | composer | idle (repetir fecha) | idle (repetir fecha) |
| `swipe-down` | idle | idle | idle | idle |
| `dismiss` (fora/X) | idle | idle | idle | idle |
| `send` (caixinha) | mini | mini | mini | mini (continua) |
| `expand` (resposta) | idle | idle | idle | idle + chat cheio |
| `open-full` (clique) | idle | idle | idle | idle + chat cheio |

O chat cheio (`open`) é ortogonal: abrir ele sempre volta a superfície
pra `idle`, e fechar ele devolve só a bolinha. Cancelar tem quatro
jeitos equivalentes em qualquer estado: tocar fora, deslizar pra
baixo, repetir o gesto que abriu e o X da superfície.

## Animação e performance (60 fps)

- **Seguir o dedo sem re-render:** durante o deslize, o deslocamento
  amortecido e o brilho do medalhão são escritos direto no DOM via
  refs (`transform`/`box-shadow`), fora do ciclo de render do React.
  O único estado React do gesto é a dica textual, que só muda quando a
  direção muda. Soltar devolve com transição de mola
  (`cubic-bezier` com leve overshoot).
- **Só `transform` e `opacity`** nas animações de abertura, bolhas e
  envio — propriedades compostas na GPU, sem layout/paint por frame.
  Abertura com overshoot curto (0,34–0,42 s), bolha nascendo do lado
  de quem fala, resposta com brilho que apaga, botão de enviar
  pulsando só quando há texto.
- **Redução de movimento:** `prefers-reduced-motion` desliga todas as
  animações CSS e o seguir-o-dedo (o gesto continua funcionando,
  só sem deslocamento visual).

## Acessibilidade

- O botão do medalhão anuncia todos os gestos no nome acessível;
  setinhas da dica são decorativas (`aria-hidden`).
- Superfícies são grupos rotulados; a conversa compacta usa
  `aria-live="polite"` pra resposta ser anunciada; expandir é botão
  de verdade (na resposta e em "Abrir conversa"), alvos ≥ 40 px.
- Erro na miniatura mostra a mesma mensagem em primeira pessoa e o
  mesmo "Tentar de novo" do chat cheio; sem sinal, avisa que guardou
  e envia quando voltar — nada some em silêncio.

## O que não muda

Gestos, dica permanente e cancelar da PR #303; chat cheio, histórico,
fila offline, retry por mensagem e áudio. A miniatura não cria
conversa paralela: é a mesma conversa que aparece na lista de
recentes e que o clique abre.
