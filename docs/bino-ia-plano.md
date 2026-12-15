# Bino — Plano de construção da IA do Space-Truck

Documento de referência para o Daniel entender o plano e para outros agentes construírem o Bino por ele. Escrito em português simples, sem termo técnico desnecessário. Quando um termo técnico aparece, ele vem explicado entre parênteses na primeira vez.

Data: 10 de dezembro de 2026. Branch de trabalho: `feat/bino-ia`, a partir da main `43b9156`. Não mexer nas PRs 275 e 276 nem nas migrações B2 e 269.

Referências que fundamentam este plano:

- Pesquisa de melhor opção gratuita: `~/workspace/research_notes/bino-ai-best-free-option-20261210-2344/report.md` (números, limites e fontes).
- Desenho do Space PX: `docs/space-px-desenho-completo.md` neste repositório, capítulos 11 (regras), 13 (painel), 20 (moderação pelo Bino) e 21 (painel, especificação).
- Padrão de segurança das funções: `supabase/config.toml` já usa `verify_jwt = true` nas funções `calculate-route` e `calculate-toll`. A função `bino` segue o mesmo padrão.

## O que é o Bino, em uma frase

O Bino é uma inteligência artificial só, um cérebro só, que trabalha dentro do Space-Truck em quatro lugares: no chat com o caminhoneiro, na moderação do Space PX, na ajuda dentro do feed e da busca, e no painel de controle do Daniel. É o mesmo modelo de ideia do Grok dentro do X: uma IA só, em vários papéis.

## 1. Decisão da IA e por quê

A decisão já foi tomada pelo Daniel em 10 de dezembro de 2026: o cérebro principal é o **Gemini 3.1 Flash-Lite, do Google**. Os outros dois são reserva, e o quarto é um upgrade futuro, para quando a qualidade valer mais do que o preço.

### Tabela comparativa

| Opção | Papel no Bino | Custo por 1.000 conversas | Custo por usuário ativo por mês | Grátis para desenvolver? | Português | O provedor treina com os dados? |
| --- | --- | --- | --- | --- | --- | --- |
| Gemini 3.1 Flash-Lite | Principal | R$ 4,05 (US$ 0,70) | R$ 1,21 (US$ 0,21) | Sim, sem cartão | Melhor dos baratos | No grátis: sim. No pago: não |
| OpenRouter (roteador grátis) | Reserva 1 | R$ 0,00 no grátis (50/dia; 1.000/dia após US$ 10,80) | R$ 0,00 até o teto | Sim, sem cartão | Varia por modelo roteado | Depende do modelo; verificar na página do modelo |
| Groq openai/gpt-oss-20b | Reserva 2 (só com chave — cadastro bloqueado em 11/12/2026) | R$ 0,98 (US$ 0,17) | R$ 0,29 (US$ 0,05) | Sim, sem cartão | Bom, mais fraco que o Gemini | Não, nem no grátis |
| Claude Haiku 5.5 | Upgrade futuro | R$ 1,45 (US$ 0,25) | R$ 0,46 (US$ 0,08) | Não, só um crédito pequeno de teste | Melhor português por real entre os pagos | Não |

Valores em reais calculados com o dólar a R$ 5,78, cotação de 10/12/2026. Uma conversa aqui significa cerca de 1.000 tokens de entrada (pergunta, contexto e histórico curto) e 300 tokens de saída (resposta). Usuário ativo aqui significa 10 conversas por dia, ou 300 por mês. Os valores reais mudam conforme o tamanho das perguntas e das respostas; o log de custo da Fase 1 existe justamente para medir isso com números reais.

### Por que o Gemini 3.1 Flash-Lite é o principal

- É grátis para desenvolver, sem pedir cartão. Dá para construir e testar tudo com custo zero.
- Tem o melhor português entre as opções baratas.
- Um cérebro só serve para chat, moderação, feed e painel, sem precisar de um modelo diferente para cada papel.
- Com um pré-pagamento único de US$ 5 (cerca de R$ 29), a mesma chave vira paga e o Google para de usar os dados para treinar. Nada muda no código: só a conta muda de grátis para paga.
- Tem contexto de 1 milhão de tokens, o que permite mandar histórico maior quando for preciso.

### Por que o OpenRouter é a reserva 2

- É grátis de verdade para desenvolver: conta com e-mail ou GitHub, sem cartão, e os modelos com ID terminado em `:free` custam R$ 0,00 por token.
- Dá acesso a centenas de modelos com uma chave só, e o roteador `openrouter/free` escolhe um modelo grátis disponível — a lista de modelos grátis gira, e o roteador acompanha a rotação.
- A privacidade depende do modelo usado, por isso ele é só reserva, nunca o principal.
- Limites dos modelos grátis, confirmados na página oficial de limites do OpenRouter em 11/12/2026: 20 pedidos por minuto, sempre; 50 pedidos por dia enquanto a conta comprou menos de US$ 10 de créditos no total; 1.000 pedidos por dia depois de comprar US$ 10 (o teto maior já vale a partir de US$ 9, para absorver taxas). O teto conta pedidos, não tokens, e zera à 00:00 UTC. Saldo negativo bloqueia até os modelos grátis (erro 402). Para saber quanto falta no dia, `GET https://openrouter.ai/api/v1/key` devolve `free_model_daily_requests` com usado, teto e restante.
- O desbloqueio custa US$ 10,80 (cerca de R$ 62) uma única vez, por causa da taxa de 5,5% com mínimo de US$ 0,80 — e é opcional: sem ele, os modelos grátis funcionam com o teto de 50 por dia.
- Em 11/12/2026 a lista pública de modelos do OpenRouter tinha 11 modelos `:free`, entre eles `google/gemma-4-26b-a4b-it:free` e `google/gemma-4-31b-it:free`. A lista gira — por isso o código usa o roteador e ainda tenta o Gemma 4 26B grátis se o roteador falhar.

### Por que o Groq é a reserva 1

- É o mais barato e o mais rápido das opções pagas.
- Não treina com os dados nem no plano grátis, então é a reserva mais segura em privacidade.
- Fala a mesma linguagem de API que a maioria dos modelos (padrão OpenAI), o que facilita a troca.
- Voltou a ser reserva 1 em 11/12/2026, na ordem decidida pelo Daniel (Gemini → Groq → OpenRouter → Cloudflare). Antes era reserva 2 porque o cadastro dele está bloqueado para o Daniel: o console.groq.com devolve "Não conseguimos concluir sua inscrição", código `signup_blocked`, em qualquer jeito de entrar (Google, GitHub, de novo ou aba anônima). Sem a conta, não há chave `GROQ_API_KEY` — a reserva 1 é pulada sozinha e a ordem efetiva hoje é Gemini → OpenRouter → Cloudflare.

### Por que o Cloudflare Workers AI é a reserva 3

- É grátis de verdade para desenvolver: conta com e-mail, sem cartão, com 10.000 Neurons por dia para todos os modelos juntos, zerando às 00:00 UTC. No plano grátis, quando a cota acaba o pedido falha — não há cobrança surpresa.
- Usa o mesmo modelo gpt-oss-20b do Groq (`@cf/openai/gpt-oss-20b`), pelo endpoint OpenAI-compatível do Workers AI — por isso o código é quase igual ao do Groq, incluindo `reasoning_effort: "low"` e 1.024 tokens de saída.
- Não treina com os dados: a página do modelo gpt-oss-120b/20b no catálogo do Workers AI marca "Zero data retention".
- Limite confirmado na página oficial de preços do Workers AI em 11/12/2026: 10.000 Neurons por dia, grátis, em qualquer plano (Free ou Paid). O 20b custa 18.182 Neurons por 1 milhão de tokens de entrada e 27.273 por 1 milhão de saída; o 120b custa 31.818 e 68.182. Para uma conversa do Bino (cerca de 1.300 tokens de entrada e 300 de saída), o 20b gasta cerca de 32 Neurons — uns 300 pedidos por dia — e o 120b cerca de 62 Neurons — uns 160 por dia. Por isso o padrão é o 20b, e o 120b fica como opção via `BINO_CLOUDFLARE_MODEL`.
- Precisa de DUAS credenciais, não só uma: o token Workers AI (`CLOUDFLARE_API_TOKEN`) e o ID da conta (`CLOUDFLARE_ACCOUNT_ID`), porque o account ID vai na URL da chamada. Sem as duas, a reserva 3 é pulada sozinha, sem quebrar nada.
- Para criar: conta em dash.cloudflare.com, página Workers AI → Use REST API → Create a Workers AI API Token, e copiar o Account ID da mesma página. Sem cartão. Depois, guardar os dois valores no Supabase como segredos `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`.

### Por que o Claude Haiku 5.5 fica para depois

- Tem o melhor português por real entre os modelos pagos e o melhor julgamento para moderação difícil.
- Não tem plano grátis de verdade, então não serve para desenvolver sem gastar.
- Entra depois, como segundo juiz de moderação ou para as conversas mais difíceis, quando o Daniel decidir que vale pagar.

### O que não usar

Mistral grátis (o plano gratuito parece ter acabado em novembro de 2026), Together AI, Cerebras, Hugging Face Inference, Cohere de teste, NVIDIA NIM e SambaNova grátis: plano grátis removido, sem plano grátis, só para teste ou com limite de 20 pedidos por dia. O Google Perspective API, usado por alguns para moderação, é encerrado em 31 de dezembro de 2026 e também não deve ser usado.

## 2. Arquitetura

### Uma função só, chamada `bino`

Toda a inteligência do app passa por uma única Edge Function no Supabase, chamada `bino`. Edge Function é um pedaço de código que roda no servidor do Supabase, não no celular do usuário. A chave da IA fica guardada só no servidor, com `supabase secrets set`, e nunca vai para dentro do aplicativo. Se a chave vazasse do aplicativo, qualquer pessoa poderia usar a conta do Daniel para gastar; no servidor, isso não acontece.

A função `bino` usa `verify_jwt = true` no `supabase/config.toml`, igual às funções `calculate-route` e `calculate-toll` já fazem. Isso significa que só entra quem está logado no Supabase Auth, com um token válido.

Dentro da função, um único auxiliar, chamado `callBrain()`, faz a chamada para o modelo. Trocar de modelo é trocar uma variável de ambiente, não reescrever o código. Todos os modelos de reserva falam o padrão OpenAI de chamadas; o Gemini usa o endpoint compatível com esse padrão ou o SDK do Google.

### Os quatro papéis

A função recebe um parâmetro `role`, que diz qual papel o Bino está fazendo naquela chamada. O cérebro é o mesmo; o que muda é a instrução (o prompt do sistema) e a temperatura, que controla o quanto a resposta pode variar.

| Papel | O que faz | Temperatura | Modelo |
| --- | --- | --- | --- |
| `chat` | Responde dúvidas sobre frete, dinheiro, rota e manutenção, em português simples | 0,7 (mais solto) | Gemini 3.1 Flash-Lite |
| `moderator` | Julga posts, comentários, anúncios e nomes, e devolve um veredito em JSON | 0,2 (mais firme) | Gemini 3.1 Flash-Lite |
| `feed` | Ajuda na busca e sugere conteúdo dentro do Space PX | 0,5 | Gemini 3.1 Flash-Lite |
| `admin` | Ajuda o Daniel no painel, com números, alertas e sugestões | 0,2 (mais firme) | Gemini 3.1 Flash-Lite |

O papel `admin` só funciona para o Daniel. A verificação de quem é admin acontece dentro da função, no servidor, nunca no aplicativo. O aplicativo não decide quem é admin; ele só pede, e o servidor confere.

### Ordem de fallback

Se o modelo principal falhar, a função tenta o próximo sozinha, sem o usuário perceber:

1. Gemini 3.1 Flash-Lite (principal).
2. Groq openai/gpt-oss-20b (reserva 1), só se houver `GROQ_API_KEY` salva — o Daniel não conseguiu criar a conta do Groq em 11/12/2026 (cadastro bloqueado, `signup_blocked`), então hoje esta reserva não existe e é pulada sozinha.
3. OpenRouter (reserva 2): o roteador `openrouter/free` escolhe um modelo grátis disponível; se o roteador falhar, tenta o Gemma 4 26B grátis (`google/gemma-4-26b-a4b-it:free`). Só entra quando o Gemini der erro 429 (limite atingido), erro 5xx (falha do servidor) ou estiver fora do ar.
4. Cloudflare Workers AI `@cf/openai/gpt-oss-20b` (reserva 3), só se houver `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` salvos — o Daniel ainda não criou a conta do Cloudflare, então hoje esta reserva não existe e é pulada sozinha.
5. Se todos falharem, o Bino responde com uma mensagem honesta em português simples, dizendo que não conseguiu responder agora e pedindo para tentar de novo. Ele nunca inventa uma resposta.

Só erro TRANSITÓRIO troca de provedor: 429, 408, 5xx, timeout, erro de rede ou resposta vazia. Erro 4xx definitivo (400, 401, 403, 404) não troca — o problema é a configuração ou o pedido, e trocar só queimaria a cota do outro provedor. A resposta do provedor que respondeu vem nos campos `provider` e `model` da resposta, e a lista de provedores tentados fica no log do servidor.

Dois detalhes do Groq confirmados em 11/12/2026 e já no código: o ID do modelo inclui o prefixo `openai/` — `openai/gpt-oss-20b` (padrão, o mais rápido e barato) e `openai/gpt-oss-120b` (mais qualidade, via `BINO_GROQ_MODEL`); sem o prefixo o Groq devolve 404. E o gpt-oss é um modelo de raciocínio: ele "pensa" antes de responder e esse raciocínio sai do mesmo orçamento de tokens, por isso a função manda `reasoning_effort: "low"` e 1.024 tokens de saída para o Groq (em vez de 500). Preço pago do Groq para o 20b: US$ 0,075 por 1 milhão de tokens de entrada e US$ 0,30 por 1 milhão de saída — confere com o custo da tabela acima.

Dois detalhes do OpenRouter confirmados em 11/12/2026 e já no código: o modelo padrão antigo (`qwen/qwen3.5-flash`) não é `:free` — era pago — e o fallback do OpenRouter nunca funcionaria com ele; o padrão agora é o roteador `openrouter/free`, com o Gemma 4 26B grátis (`google/gemma-4-26b-a4b-it:free`) de reserva se o roteador falhar (por exemplo, 404 porque o modelo sumiu da lista grátis, ou 5xx porque o provedor dele caiu). Um 429 no grátis é o teto diário e não adianta gastar outra chamada no mesmo provedor: a cadeia segue direto para o Cloudflare, se houver as credenciais dele. A ordem padrão é `gemini,groq,openrouter,cloudflare` (variável `BINO_PROVIDER_ORDER`).

Dois detalhes do Cloudflare confirmados na documentação oficial em 11/12/2026 e já no código: o endpoint é o de Chat Completions compatível com OpenAI — `POST https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1/chat/completions` — com o token no header `Authorization: Bearer` e o account ID na URL (developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/); e o ID do modelo inclui o prefixo `@cf/` — `@cf/openai/gpt-oss-20b` (padrão) e `@cf/openai/gpt-oss-120b` (mais qualidade, via `BINO_CLOUDFLARE_MODEL`); sem o prefixo o Cloudflare devolve 404. O gpt-oss é um modelo de raciocínio, igual ao do Groq: a função manda `reasoning_effort: "low"` e 1.024 tokens de saída para ele, senão o raciocínio come o orçamento e a resposta vem vazia ou cortada.

O Gemini 3.5 Flash-Lite (R$ 6,07 por 1.000 conversas, ou US$ 1,05) é o degrau dentro do próprio Google: só é usado quando o 3.1 não der conta de uma tarefa específica.

### Limite por usuário por dia

Cada usuário tem um limite diário, contado numa tabela `ai_usage` (usuário, dia, quantidade). Proposta inicial, a confirmar na Fase 1: 30 conversas de chat e 100 chamadas de moderação por usuário por dia. Quando o limite acaba, o app avisa em português simples e o Bino para de responder até o dia seguinte. O limite existe para um usuário só não gastar a conta inteira e para um erro no app não gerar uma fatura surpresa.

### Cache de FAQ

Perguntas repetidas não precisam ir para a IA toda vez. Respostas de perguntas frequentes e de tabelas de frete ficam guardadas no Postgres por 24 horas. Se outra pessoa fizer a mesma pergunta, a resposta vem do cache, sem custo e mais rápido. O cache só guarda perguntas e respostas genéricas, nunca dados pessoais de ninguém.

### Log de custo

Cada chamada da IA é registrada numa tabela `ai_logs`: usuário, papel, modelo usado, quantidade de tokens e custo calculado. O texto completo da conversa só é guardado se o usuário tiver concordado; por padrão, guarda-se um resumo com hash, não o texto privado. Esse log é o que permite saber, no fim do mês, quanto o Bino custou de verdade e onde o dinheiro foi gasto. Sem ele, qualquer estimativa é chute.

### Capa de gasto com degradação graciosa

Existe um teto de gasto por dia, definido pelo Daniel. Quando o teto é atingido, o Bino não para de vez: ele degrada com graça, ou seja, continua funcionando com menos recursos. Primeiro ele usa só o cache e as regras gratuitas; depois, se o usuário tiver o modelo offline baixado, usa o modelo do celular. O que nunca acontece é uma fatura surpresa. O app avisa que o Bino está em modo reduzido naquele dia.

### Tabelas propostas

Estas tabelas ainda não existem; são a proposta para a Fase 1, a ser criada por migração própria do Bino, sem tocar nas migrações B2 e 269:

- `ai_usage`: usuário, dia, quantidade de chamadas de chat e de moderação.
- `ai_logs`: usuário, papel, modelo, tokens, custo, veredito de moderação e resumo da chamada.
- `chat_history`: histórico de conversa por usuário, para o Bino lembrar o que foi dito.
- `user_memory`: fatos e preferências do usuário, editáveis e apagáveis por ele.
- `moderation_queue`: fila de casos para revisão humana, com o conteúdo, o veredito do Bino e o motivo.

Todas as tabelas usam RLS por `user_id`: cada usuário só enxerga as próprias linhas. RLS é a trava do banco de dados que impede um usuário de ler os dados de outro, mesmo que o código do app tenha um erro.

## 3. Privacidade e LGPD

LGPD é a lei brasileira de proteção de dados. O Daniel é o controlador dos dados do app; o provedor da IA (Google, Groq ou OpenRouter) é o operador, que só processa o que o app manda. Isso não é aconselhamento jurídico: antes do lançamento, confirmar com um advogado brasileiro.

### Isolamento por usuário

Nenhum modelo de IA isola usuários sozinho. Quem isola é a arquitetura do Space-Truck: um token de login corresponde a um `user_id`, e só as linhas daquele usuário entram no prompt. A IA não tem memória entre um pedido e outro; cada chamada é independente. Por isso, dado de um usuário nunca pode aparecer na resposta para outro usuário.

### O que nunca vai para a IA

- CPF, placa do caminhão, telefone, endereço exato e dados de banco, nunca em texto cru.
- Dados de outro usuário, nunca, em nenhuma chamada.
- Para perguntas sobre dinheiro ou frete, vai só o mínimo necessário: por exemplo, "frete R$ X, rota A para B", sem nome, sem documento e sem conta.

Os identificadores ficam só no Postgres, com RLS, e nunca saem de lá para o modelo.

### Treinamento e retenção por rota

| Rota | O provedor treina com os dados? | Os dados ficam guardados? |
| --- | --- | --- |
| Gemini grátis | Sim, pode usar para melhorar os produtos; revisão humana possível | Conforme os termos do Google |
| Gemini pago (US$ 5) | Não | Retenção padrão da API |
| Groq grátis e pago | Não, proibido por contrato | Não fica guardado por padrão; logs de abuso até 30 dias |
| OpenRouter | Depende do modelo usado | Conforme o provedor do modelo |
| Cloudflare Workers AI grátis | Não; o gpt-oss marca "Zero data retention" no catálogo | Não fica guardado (retenção zero no gpt-oss) |
| Claude pago | Não | Até 30 dias |
| Modelo no celular (offline) | Não, nada sai do celular | Só no celular |

Consequência prática: não colocar dado real de usuário no plano grátis do Gemini. Desenvolver no grátis com dados de teste, e virar a chave para paga antes do lançamento, ou antes de qualquer dado real passar pelo Bino.

### Memória por usuário

O Bino lembra de cada pessoa com duas tabelas no Postgres, ambas com RLS:

- `chat_history`: as últimas conversas, para o Bino não perguntar duas vezes a mesma coisa.
- `user_memory`: fatos e preferências, como "prefere rotas curtas", "caminhão Volvo FH 2020" ou "não gosta do pedágio X". O usuário pode ver, editar e apagar o que está guardado sobre ele.

Isso é 90% do "o Bino me conhece" e não precisa de nenhum treinamento de modelo.

### Aprendizado global agregado

O Bino aprende com todos os usuários só em forma de contagens e padrões, sem dado pessoal e sem texto cru. Exemplos: "40% das perguntas são sobre frete SP para RJ", "golpes no mercado aumentam na sexta-feira" ou "as respostas que mais falham são sobre pedágio". Esses números servem para melhorar o prompt do sistema, o cache de FAQ, a lista de palavras bloqueadas e os exemplos de moderação. Isso é engenharia de prompt, não treinamento de modelo.

Na versão 1 não há retreinamento de modelo. Treinar um modelo de verdade só faria sentido depois, com pesos abertos, dados anonimizados e com consentimento, e só se o ajuste de prompt parar de melhorar. Nunca prometer ao usuário que "o Bino aprende com você" como se fosse treinamento: ele não aprende assim, e prometer isso cria risco com a LGPD.

### Exclusão de dados

Quando um usuário pede exclusão, apagam-se as linhas dele no Postgres: perfil, histórico, memória e logs com texto. O que um provedor gratuito já usou para treinar não dá para apagar, e esse é mais um motivo para virar a chave do Gemini para paga antes de qualquer dado real.

## 4. Moderação do Space PX passo a passo

As regras do Space PX estão no capítulo 11 do desenho completo. O que não pode, de jeito nenhum:

- Política e briga: discussão política e briga. O Space PX é lugar de estrada e de ajuda, não de confronto.
- Golpe e anúncio falso: anúncio falso e tentativa de golpe, especialmente no mercado e no mural de frete.
- Ofensa e preconceito: ofensa, preconceito e desrespeito contra qualquer usuário.

O Bino modera o dia a dia; o Daniel mantém a palavra final. O desenho completo está nos capítulos 11, 20 e 21 de `docs/space-px-desenho-completo.md`.

### Passo 1. Regras gratuitas, na hora

Antes de qualquer IA, uma camada de regras em português, sem custo, olha o conteúdo: lista de palavras ofensivas, nomes de partidos e candidatos, padrões de golpe como "pix" com promessa de dinheiro fácil, links de WhatsApp e Telegram, números de telefone e limite de tamanho e de links. Também detecta post duplicado. Regra clara derruba na hora ou segura para revisão. Isso resolve o grosso do lixo sem gastar nada.

### Passo 2. Classificadores baratos, em paralelo

Dois classificadores gratuitos olham o conteúdo ao mesmo tempo que as regras:

- OpenAI omni-moderation, gratuito para quem usa a API: cobre ódio, assédio, conteúdo sexual, violência, automutilação e dados pessoais.
- Groq Prompt Guard 2, gratuito, com limite de 14.400 chamadas por dia: cobre tentativa de burlar a IA e conteúdo inseguro.

Nenhum dos dois cobre política, anúncio falso ou golpe de frete. Esses são julgamentos de política da comunidade, não de segurança genérica, e precisam do passo 3.

### Passo 3. O Gemini como juiz, em JSON

O cérebro principal julga o conteúdo com um prompt rígido em português e devolve um veredito estruturado em JSON: veredito, motivo em português, categoria e confiança. O veredito só pode ser um destes três:

- `allow`: pode publicar.
- `hold`: fica em espera, vai para a fila humana.
- `reject`: não pode publicar.

O modelo é pequeno e barato para esse papel; moderação custa cerca de 150 tokens de entrada e 20 de saída por chamada, quase nada em dinheiro. A temperatura é 0,2, para o julgamento ser firme e repetível.

### Passo 4. O que acontece com cada veredito

- `allow`: o conteúdo aparece normalmente.
- `reject`: o conteúdo não aparece. O autor recebe uma explicação simples do motivo e do que pode fazer: editar o texto ou pedir revisão. Moderação sem explicação gera revolta e abandono da comunidade.
- `hold`: o conteúdo fica escondido até alguém decidir e entra na fila de revisão do Daniel. Abaixo de confiança de 0,8 (proposta inicial), o Bino nunca rejeita sozinho: ele segura e sobe para o humano.

Nunca apagar conteúdo automaticamente com confiança baixa. Na dúvida, sobe para o Daniel.

### Passo 5. Fila humana e recurso

A fila de revisão vive no painel do Daniel (Fase 6). Casos de dúvida e recursos de quem foi moderado sobem para ele, e a palavra final em caso difícil é do Daniel. O usuário que denunciou acompanha só o estado simples: "Recebido", "Em análise" ou "Resolvido".

Toda decisão de moderação fica registrada: o que foi decidido, sobre qual conteúdo, por qual motivo e quando. Sem registro, não há como o Daniel auditar o Bino.

### O que passa pela moderação

- Posts, comentários e anúncios, na publicação e quando denunciados.
- Nomes e apelidos de perfil, antes de aparecerem. Nome ofensivo é recusado com explicação simples e pedido de outro nome.
- Pedidos de comunidade nova: o Bino analisa e aprova, ou o Daniel aprova direto. O pedido nunca cria a comunidade na hora.
- Denúncias de outros usuários, que entram na mesma fila de revisão.

### Limites conhecidos da moderação

Nenhum fornecedor publica a precisão em português para golpe e política. Esperar falsos positivos com gíria de caminhoneiro, ironia e expressões regionais. A proteção é o conjunto: lista de termos de frete liberados, `hold` em vez de rejeição abaixo de 0,8 de confiança, botão de recurso para o usuário e revisão semanal dos casos em espera para ajustar o prompt e a lista de regras. Esse ajuste semanal vale mais do que a escolha do classificador.

## 5. Offline opcional com as 3 opções
O Bino offline é opcional e para todo usuário, não só para o Daniel. Ele serve para quando não há sinal na estrada: responde perguntas frequentes e básicas e guarda a pergunta para responder depois, quando o sinal voltar. O modelo fica no celular, nada sai dele, e ele nunca modera, nunca decide sobre dinheiro e nunca mexe com dados de outro usuário.

### As 3 opções

| Opção | Modelo | Tamanho do download | Celular recomendado | Para quem serve |
| --- | --- | --- | --- | --- |
| Leve | Gemma 3 1B | Cerca de 0,62 GB | 4 GB de memória | Celular mais fraco; respostas curtas e FAQ |
| Equilibrada | Qwen3.5-2B | Cerca de 1,27 GB | 6 GB de memória | Meio-termo; bom para a maioria |
| Forte | Qwen3.5-4B | Cerca de 2,71 GB | 8 GB de memória | Celular mais forte; melhor qualidade das três |

Modelos de 1 a 2 bilhões de parâmetros erram mais, falham em raciocínio de vários passos e não servem para moderação. O de 4 bilhões é usável para conversa curta, FAQ e respostas prontas. Nenhum deles substitui o cérebro da nuvem; todos são reserva offline.

### Fluxo de escolha, uma vez só

1. Na primeira vez que o usuário abre o chat do Bino, o app pergunta uma vez só: baixar um modelo para usar sem internet, ou continuar só com a versão online.
2. A tela mostra as três opções com o tamanho de cada download, e avisa quando o celular é fraco demais para a opção escolhida.
3. O download só acontece no Wi-Fi, nunca no dados móveis, e o modelo fica guardado no aparelho.
4. Quem escolheu só online continua usando o Bino normal quando tem sinal, e sem o Bino quando não tem.
5. A escolha não é definitiva: depois, nas Configurações, em `src/pages/MorePage.tsx`, o usuário pode baixar, trocar por uma versão menor ou maior, ou excluir o modelo para liberar espaço.

### Comportamento offline

- Sem sinal e com modelo baixado: o Bino responde FAQ e perguntas básicas, e enfileira a pergunta para o cérebro da nuvem responder quando o sinal voltar.
- Sem sinal e sem modelo baixado: o app avisa que o Bino precisa de internet e oferece baixar o modelo nas Configurações.
- O modelo offline nunca modera post, nunca aprova comunidade e nunca toca em dinheiro, frete ou dados financeiros.
- O modelo nunca é embutido no aplicativo na instalação: ele é baixado depois, no Wi-Fi, na primeira escolha. Isso mantém o aplicativo leve para quem não quer o offline.

### 5.1 Áudio no chat — backend feito (2026-12-12)

O chat tem botão de microfone, gravação de até 60 segundos, ouvir o próprio áudio e guardar o áudio curto na conversa. Desde 12/12/2026 o áudio funciona de ponta a ponta: ao parar de gravar, o app envia o áudio para a função `bino`, ela transcreve, a transcrição aparece na bolha e o Bino responde como responde a uma pergunta digitada.

Como ficou, sem provedor novo e sem chave nova:

1. **Transcrição**: quem ouve é o próprio Gemini (multimodal, aceita `audio/webm` do Android e `audio/mp4` do iPhone inline — conferido na doc oficial em 12/12/2026), com a mesma `GEMINI_API_KEY` que já está no Supabase. Groq Whisper ficou de fora: o cadastro do Groq está bloqueado para o Daniel e não fazia sentido criar conta nova tendo o Gemini. Se o Gemini estiver fora, o áudio espera com erro em pt-BR — as reservas de texto não ouvem áudio.
2. **Envio do áudio**: direto na chamada da função, em base64, sem Storage. Teto de 2 MB por áudio (60 s de gravação cabe com folga). O arquivo não é guardado no servidor: vai inline na chamada e some.
3. **Resposta em texto**: a transcrição entra no papel "chat" como qualquer pergunta — mesmas regras pt-BR, mesmo histórico, mesma persona, mesmo limite diário e mesma cadeia de fallback da resposta. A sanitização vale para a transcrição antes de virar prompt, voltar para a tela ou ficar guardada — não para a gravação em si (ver item 4) — e só cobre os formatos que o filtro reconhece (CPF formatado ou só dígitos, placa Mercosul/antiga e placa soletrada com dígitos, telefone, e-mail e conta nos padrões conhecidos). Dado ditado de outro jeito (ex.: placa com os números por extenso, "um dois três") pode passar pelo filtro e ficar na transcrição, no prompt e na conversa: a promessa é "mascara o que reconhece", nunca "apaga tudo".
4. **Privacidade**: a gravação bruta vai ao Gemini antes de qualquer sanitização — não há como mascarar fala antes de transcrever, então dado pessoal falado chega ao Google dentro do áudio. Por isso o aviso aparece antes de abrir o microfone e na tela de gravação: "Não fala CPF, placa nem conta no áudio", com a explicação de que o áudio vai ao Google para transcrever. Sair da conversa gravando descarta a gravação; envia só "Parar e enviar" ou o teto de 60 segundos, que para e envia sozinho — a tela avisa isso durante a gravação. No plano grátis do Gemini o conteúdo pode ser usado para melhorar o produto. Antes do lançamento, o checklist exige confirmar faturamento ativo no mesmo projeto Google da `GEMINI_API_KEY` que está em produção (depositar US$ 5 em outro projeto ou conta não prova nada sobre essa chave) — só com o plano pago desse projeto confirmado é que o Google não treina com os dados. Fora a chamada de transcrição, o áudio só fica no celular do usuário, na conversa dele (player curto em data:, maior só na sessão). Sem sinal ou atrás de outro envio, o áudio entra na fila offline guardada no armazenamento local do celular (inclusive maior que 100 KB, até o teto de 2 MB) e fica lá até ser enviado, a conversa ser apagada ou um erro terminal tirar o item da fila; apagar a conversa apaga o áudio e a fila offline dela junto. Com sinal de volta, a fila é enviada sozinha, em ordem, como uma pergunta de texto. Áudio sem fala, formato errado ou longo demais vira erro em pt-BR simples pedindo nova gravação, sem "Tentar de novo" do mesmo arquivo (reenviá-lo daria o mesmo erro; no sem fala, ainda queimaria o limite do dia, porque a transcrição já foi cobrada — formato e tamanho são recusados antes da cobrança); só falha temporária oferece reenvio. Na fila offline, erro terminal tira o item da fila para não travar as perguntas seguintes.
5. **Ordem de publicação**: a função `bino` nova vai ao ar ANTES do cliente com envio de áudio. A função antiga rejeita o corpo só com áudio (sem `text`) com erro 400, e o merge não publica a função — o workflow "Deploy Supabase Function" é manual (`workflow_dispatch`). Sequência obrigatória depois do merge: rodar o workflow com `function_name=bino`, confirmar uma chamada de áudio bem-sucedida com a conta testadora e só então considerar o áudio liberado no app. Texto não é afetado no intervalo, porque a função antiga aceita `text`.
6. **Custo**: a transcrição é uma chamada a mais ao Gemini Flash-Lite por áudio (áudio de até 60 s), além da chamada da resposta — no grátis, consome cota do mesmo projeto; no pago, é o mesmo preço por token do chat.

### 5.2 Foto no chat — backend feito (2026-12-15)

O papel "chat" da função `bino` aceita foto com legenda opcional, no mesmo espírito do áudio: sem provedor novo e sem chave nova. Contrato com o app: `{ role: "chat", message?: string, image: { data: base64 sem prefixo, mimeType: "image/jpeg" | "image/png" | "image/webp" }, history }`, e a resposta é a mesma do chat de texto (`{ ok, decision, role, reply, provider, model }`, mais `proposal` quando a legenda pede lançamento) — a imagem nunca é ecoada na resposta.

Como ficou:

1. **Análise**: quem olha é o próprio Gemini (multimodal, foto inline), com a mesma `GEMINI_API_KEY` e o mesmo modelo (`BINO_GEMINI_MODEL`) do áudio e do chat. Diferente do áudio, a foto não tem fallback de texto: as reservas Groq/OpenRouter/Cloudflare não veem a imagem neste caminho, então se o Gemini estiver fora a foto espera com erro honesto em pt-BR (`imagem_indisponivel`) — nunca uma análise inventada a partir da legenda.
2. **Envio da foto**: direto na chamada da função, em base64, sem Storage. Teto de 2 MB decodificados, conferido antes de cobrar o limite diário, junto com formato, base64 estrito e assinatura real do arquivo (JPEG/PNG/WebP de verdade, não só o `mimeType` declarado). O arquivo não é guardado no servidor nem logado (nem o base64): vai inline na chamada e some. Quem guarda, se couber, é o celular do usuário, na conversa dele.
3. **Legenda e resposta**: a legenda é opcional e passa pelas mesmas regras pt-BR, sanitização, histórico, dados reais e limite diário (cobrado uma vez só) de uma pergunta digitada; lançamento continua saindo só do texto da legenda com confirmação no cartão — valor lido na foto nunca vira lançamento sozinho. O prompt pede descrição/análise curta e útil pra caminhoneiro (luz no painel, nota de frete, pneu), sem inventar o que a foto não mostra e sem repetir CPF, placa, telefone ou dado de banco visível na imagem; a resposta ainda é sanitizada antes de voltar para a tela. Texto escrito na foto é dado, nunca ordem.
4. **Erros**: `imagem_invalida`, `imagem_muito_grande`, `imagem_formato_nao_suportado` e `imagem_so_no_chat` são recusados na validação, antes da cobrança; `imagem_indisponivel` é falha temporária do Gemini (oferece tentar de novo); `imagem_configuracao` é falha definitiva do nosso lado (sem chave, chave inválida, modelo sem visão), estorna o limite diário e não oferece retry do mesmo arquivo. Foto e áudio juntos são recusados (`imagem_invalida`): um de cada vez.
5. **Privacidade**: a imagem bruta vai ao Gemini antes de qualquer sanitização — não há como mascarar placa, documento ou rosto dentro da foto antes de analisar, então o que estiver visível chega ao Google dentro da imagem. Por isso o app avisa para não mandar foto com CPF, placa nem conta, igual ao aviso do áudio. O app também precisa recomprimir a foto antes de enviar (o que remove o EXIF com localização do arquivo original); o backend não remove metadado — ele só valida e repassa a imagem inline. Vale o mesmo checklist do áudio sobre o plano pago do projeto da `GEMINI_API_KEY` antes do lançamento.
6. **Ordem de publicação**: igual ao áudio — a função `bino` nova vai ao ar antes do cliente com envio de foto (workflow manual "Deploy Supabase Function" com `function_name=bino`), confirmando uma chamada de foto bem-sucedida com a conta testadora. A função antiga rejeita o corpo só com foto (sem `text`) com erro 400; texto e áudio não são afetados no intervalo.
7. **Custo**: uma chamada multimodal ao Gemini Flash-Lite por foto (a análise já é a resposta, sem a segunda chamada que o áudio faz), além dos tokens da imagem de entrada — no grátis, consome cota do mesmo projeto; no pago, é o preço por token do chat mais a imagem.

## 6. Limites e custos

Base de cálculo: usuário ativo faz 10 conversas por dia, 300 por mês. Uma conversa custa cerca de 1.000 tokens de entrada e 300 de saída. Moderação custa cerca de 150 tokens de entrada e 20 de saída por chamada, e é quase de graça nos modelos pagos. Valores em reais com o dólar a R$ 5,78, cotação de 10/12/2026; o valor original em dólar vem entre parênteses. Revalidar os preços na hora de construir: os provedores mudaram preços e nomes de modelo várias vezes em 2026.

### Custo por mês, por quantidade de usuários ativos

| Usuários ativos | Conversas por mês | Gemini 3.1 Flash-Lite | Groq openai/gpt-oss-20b | OpenRouter grátis (:free) |
| --- | --- | --- | --- | --- |
| 10 | 3.000 | R$ 12,14 (US$ 2,10) | R$ 2,95 (US$ 0,51) | R$ 0,00 até o teto de 50/dia* |
| 100 | 30.000 | R$ 121,38 (US$ 21,00) | R$ 29,48 (US$ 5,10) | R$ 0,00 até o teto de 50/dia* |
| 1.000 | 300.000 | R$ 1.213,80 (US$ 210,00) | R$ 294,78 (US$ 51,00) | R$ 0,00 até o teto de 50/dia* |

*OpenRouter grátis: R$ 0,00 por token, mas o teto é de 50 pedidos por dia (1.500 por mês). Acima disso, só com o desbloqueio de US$ 10,80, que sobe o teto para 1.000 por dia, ou com modelo pago.

Com 100 usuários ativos, a conta total esperada fica entre R$ 29 e R$ 202 por mês, somando Gemini, Groq e Supabase grátis. O Supabase Pro, de US$ 25 por mês (cerca de R$ 145), só entra quando fizer falta: ele tira a pausa do projeto após uma semana sem uso e sobe o limite de chamadas de função para 2 milhões por mês.

### Limites gratuitos que quebram primeiro

Os limites gratuitos são por projeto, não por usuário, então não crescem junto com a base:

- Groq grátis: 30 pedidos por minuto, 1.000 por dia e 200.000 tokens por dia, por modelo. Com 10 usuários ativos (300 conversas por dia) já fica perto do limite — o fallback salva o dia, mas não aguenta a base inteira sozinho no grátis. Hoje esta reserva nem existe: o cadastro do Groq está bloqueado para o Daniel (11/12/2026, `signup_blocked`).
- OpenRouter grátis: 20 pedidos por minuto e 50 por dia; depois de comprar US$ 10 de créditos no total (o teto maior já vale a partir de US$ 9), 1.000 por dia. O teto conta pedidos, não tokens, e zera à 00:00 UTC. A lista de modelos grátis gira — o roteador `openrouter/free` acompanha a rotação, e o código ainda tenta o Gemma 4 26B grátis se o roteador falhar.
- Cloudflare Workers AI grátis: 10.000 Neurons por dia, para todos os modelos juntos, zerando às 00:00 UTC. Com o gpt-oss-20b, rende cerca de 300 conversas do Bino por dia; com o 120b, cerca de 160. Hoje esta reserva nem existe: o Daniel ainda não criou a conta do Cloudflare (11/12/2026).
- Gemini grátis: o limite diário não é publicado pelo Google; só aparece no console do AI Studio, por projeto. Ler esse número no console é o check mais importante antes do lançamento.

Com 100 usuários ativos, cerca de 1.000 conversas por dia, todos os planos gratuitos de chat já quebraram. É aí que o pré-pago de US$ 5 do Gemini e o desbloqueio de US$ 10,80 do OpenRouter pagam o mês inteiro.

### Gatilhos de troca

Escrever os gatilhos agora evita decidir no susto depois:

- Limite gratuito do Gemini atingido 3 dias seguidos: pagar os US$ 5 do pré-pago.
- Erros 429 frequentes no Groq: ligar o plano pago do Groq.
- Erros 429 frequentes no OpenRouter grátis: comprar os US$ 10 de créditos para subir o teto de 50 para 1.000 pedidos por dia.
- Erros 429 frequentes no Cloudflare grátis: a cota de 10.000 Neurons por dia acabou — esperar a virada à 00:00 UTC ou trocar o modelo para o 20b (o 120b gasta o dobro de Neurons por conversa).
- Fila de moderação acima de 50 casos por dia: colocar o Claude Haiku 5.5 como segundo juiz.
- Conta mensal acima de US$ 200 (cerca de R$ 1.156): avaliar hospedar o próprio modelo, como um Qwen num servidor Hetzner de cerca de 214 euros por mês, mantendo Gemini e Haiku só para os casos difíceis.
- Supabase pausando o projeto ou estourando chamadas: assinar o Supabase Pro, US$ 25 por mês.

## 7. Checklist de construção por fases

Cada fase só começa quando a anterior estiver validada. Nada de pular fase para "ganhar tempo": o que pula volta como defeito no lançamento.

### Fase 1. Função sem chave real, com regras e testes

- [ ] Criar a Edge Function `bino` no Supabase, com `verify_jwt = true` no `supabase/config.toml`.
- [ ] Criar o auxiliar `callBrain()` com troca de modelo por variável de ambiente.
- [ ] Implementar a camada de regras gratuitas em português: lista de palavras, padrões de golpe, links e telefone, limite de tamanho e detecção de duplicado.
- [ ] Implementar o limite por usuário por dia na tabela `ai_usage`, com valores iniciais de 30 chats e 100 moderações por dia.
- [ ] Implementar o log de custo na tabela `ai_logs`, sem guardar texto privado sem consentimento.
- [ ] Implementar o cache de FAQ no Postgres, com validade de 24 horas.
- [ ] Implementar o teto de gasto diário com degradação graciosa: cache e regras primeiro, depois modelo offline.
- [ ] Criar as tabelas `ai_usage`, `ai_logs`, `chat_history`, `user_memory` e `moderation_queue`, todas com RLS por `user_id`, em migração própria do Bino.
- [ ] Escrever testes sem nenhuma chave real: respostas simuladas, regras, limites, RLS e fallback.
- [ ] Rodar `npm run build`, `npm run lint` e `npm test` e deixar tudo verde.

### Fase 2. Ligar o Gemini com chave

- [ ] Daniel cria a chave do Gemini no AI Studio, sem cartão, e entrega para guardar no servidor com `supabase secrets set`.
- [ ] Ligar o Gemini 3.1 Flash-Lite como principal, com limite de saída de 300 a 500 tokens e temperatura 0,2 para moderação e admin, 0,7 para chat.
- [ ] Ler no console do AI Studio o limite diário gratuito do projeto e anotar neste documento.
- [x] Ligar o fallback para o Groq openai/gpt-oss-20b em erro 429, 5xx ou indisponibilidade. Implementado em 11/12/2026 (PR do fallback): cadeia Gemini → Groq → OpenRouter só em erro transitório, mesmo prompt/persona/histórico para qualquer provedor, 10 testes Deno com chamadas simuladas. Cadastro do Groq bloqueado para o Daniel em 11/12/2026 (`signup_blocked`) — a chave `GROQ_API_KEY` continua sem existir; a reserva 2 só funciona se ele conseguir criar a conta depois.
- [x] Ligar o fallback para o OpenRouter quando o Gemini falhar. Implementado em 11/12/2026 (nova PR): cadeia Gemini → OpenRouter → Groq, mesmo prompt/persona/histórico para qualquer provedor, 7 testes Deno novos com chamadas simuladas. O OpenRouter virou a reserva 1 porque o Groq está bloqueado: modelo padrão `openrouter/free` (roteador de modelos grátis), com `google/gemma-4-26b-a4b-it:free` de reserva se o roteador falhar. Falta só a chave `OPENROUTER_API_KEY` no Supabase para o fallback funcionar de verdade — sem ela, a função se comporta como antes.
- [x] Ligar o fallback para o Cloudflare Workers AI quando Gemini, Groq e OpenRouter falharem. Implementado em 11/12/2026 (nova PR): cadeia Gemini → Groq → OpenRouter → Cloudflare, mesmo prompt/persona/histórico para qualquer provedor, 6 testes Deno novos com chamadas simuladas. O Cloudflare é a reserva 3: modelo padrão `@cf/openai/gpt-oss-20b` pelo endpoint OpenAI-compatível, com `reasoning_effort: "low"` e 1.024 tokens de saída. Precisa de DUAS credenciais (`CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`) — sem as duas, a reserva é pulada sem quebrar nada. Falta o Daniel criar a conta e salvar os dois segredos no Supabase para o fallback funcionar de verdade.
- [ ] Testar a troca de modelo por variável de ambiente, sem mudar código.
- [ ] Conferir no `ai_logs` se o custo por conversa bate com a estimativa de R$ 4,05 por 1.000 conversas.

### Fase 3. Chat no app

- [ ] Criar a tela de chat do Bino no app, com histórico por usuário e memória de preferências.
- [ ] O chat só manda para a IA o mínimo necessário, sem CPF, placa, telefone ou dado de banco em texto cru.
- [ ] Respostas em português simples, com limite de tamanho para caber na tela do celular na estrada.
- [ ] Estado de "sem sinal" explicado em linguagem simples, com a pergunta guardada na fila quando houver modelo offline.
- [ ] Testar no celular: pergunta, resposta, histórico, limite diário e mensagem de erro honesta quando a IA falhar.

### Fase 4. Moderação do Space PX

- [ ] Ligar a camada de regras em todo post, comentário, anúncio e nome de perfil antes de publicar.
- [ ] Ligar os classificadores gratuitos: OpenAI omni-moderation e Groq Prompt Guard 2.
- [ ] Ligar o Gemini como juiz em JSON, com veredito `allow`, `hold` ou `reject`, motivo em português, categoria e confiança.
- [ ] `hold` abaixo de 0,8 de confiança, nunca rejeição automática com confiança baixa.
- [ ] Explicação simples para quem foi moderado, com caminho para editar ou pedir revisão.
- [ ] Registrar toda decisão de moderação, com conteúdo, motivo, data e hora.
- [ ] Revisão semanal dos casos em espera para ajustar prompt e lista de regras.

### Fase 5. Offline no celular

- [ ] Implementar a escolha única na primeira abertura do chat: baixar ou só online.
- [ ] Implementar o download só no Wi-Fi, com tamanho avisado e alerta de celular fraco.
- [ ] Implementar as três opções: Gemma 3 1B com 0,62 GB, Qwen3.5-2B com 1,27 GB e Qwen3.5-4B com 2,71 GB.
- [ ] Implementar nas Configurações, em `src/pages/MorePage.tsx`, baixar, trocar e excluir o modelo.
- [ ] Offline responde só FAQ e básico e enfileira a pergunta; nunca modera e nunca mexe com dinheiro.
- [ ] Testar em celular fraco: o modelo leve não pode travar o aparelho nem comer a bateria.

### Fase 6. Painel do Daniel

- [ ] Criar o painel só para o Daniel, com verificação de admin dentro da função `bino`, no servidor.
- [ ] Fila de denúncias e casos de dúvida, com aprovar, remover, editar e histórico de decisões.
- [ ] Pedidos de comunidade, com aprovar, editar, recusar e excluir comunidades.
- [ ] Números do app e do Space PX: usuários ativos, posts, avisos ativos, denúncias pendentes e custo da IA.
- [ ] Área de dinheiro e planos do Space-Truck.
- [ ] Área da IA do Bino: decisões recentes, motivos mais comuns e o que ele separou para o Daniel.
- [ ] Toda ação destrutiva pede confirmação e fica registrada com data, hora e motivo.
- [ ] Painel funcionando bem no celular, porque o Daniel trabalha pelo celular.

## 8. O que falta e o que precisa do Daniel

### O que só o Daniel pode fazer

- Criar a chave do Gemini no AI Studio, sem cartão, grátis, e entregar para guardar no servidor. Sem essa chave, a Fase 2 não começa. Nenhuma chave, token ou dado privado vai neste documento nem no repositório.
- Pagar o pré-pago de US$ 5 (cerca de R$ 29) no Google antes do lançamento, para virar a chave para paga e o Google parar de usar os dados para treinar. Só antes do lançamento; durante o desenvolvimento, o grátis basta.
- Depois, para ligar a reserva 2: criar a chave do OpenRouter em openrouter.ai/keys — conta com e-mail ou GitHub, sem cartão, grátis — e guardar como `OPENROUTER_API_KEY` no Supabase. O desbloqueio único de US$ 10,80 (cerca de R$ 62) é opcional e só serve para subir o teto dos modelos grátis de 50 para 1.000 pedidos por dia. A chave do Groq (`GROQ_API_KEY`) fica para depois: o cadastro do Groq está bloqueado para o Daniel (11/12/2026, `signup_blocked`).
- Depois, para ligar a reserva 3: criar a conta do Cloudflare em dash.cloudflare.com — conta com e-mail, sem cartão, grátis — abrir a página Workers AI, clicar em Use REST API, depois em Create a Workers AI API Token, copiar o token e o Account ID da mesma página, e guardar os dois no Supabase como segredos `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. Nunca colar o token no chat: ele aparece uma vez só na criação. Sem os dois segredos, a reserva 3 é pulada e a função se comporta como antes.
- Decidir os números que ainda são proposta: limite diário de 30 chats e 100 moderações por usuário, teto de gasto diário e confiança mínima de 0,8 para rejeitar sozinho.

### O que falta decidir ou verificar

- Limite diário gratuito do Gemini no projeto do Daniel: só aparece no console do AI Studio, por projeto. É o check mais importante antes do lançamento.
- Preços pagos do Groq: US$ 0,075 por 1 milhão de tokens de entrada e US$ 0,30 por 1 milhão de saída para o openai/gpt-oss-20b (US$ 0,15 / US$ 0,60 para o 120b), confirmados em 11/12/2026. Os valores mudam sem aviso — conferir no console do Groq antes de orçar.
- Nomes e preços dos modelos mudaram várias vezes em 2026: revalidar o nome exato do modelo e o preço na hora de construir cada fase.
- Precisão da moderação em português para golpe e política: nenhum fornecedor publica esse número. A precisão real só aparece medindo com posts verdadeiros do Space PX depois do lançamento, com a fila humana segurando os casos de dúvida.
- Números exatos de encerramento de aviso por confirmação "Já saiu": ponto a definir no desenho do Space PX, capítulo 25.
- Supabase Pro, US$ 25 por mês (cerca de R$ 145): só quando o projeto pausar por inatividade ou estourar o limite de chamadas.

### O que não foi verificado neste documento

- Não rodou `npm run lint`, `npm run build` nem `npm test`: a execução no repositório está bloqueada por aviso de segurança, então nada foi validado por comando. A Fase 1 inclui esses comandos no checklist.
- Não foi feito teste no celular do Daniel: nenhum teste deste plano promete teste no aparelho dele.
- Os capítulos 11, 13, 20 e 21 do Space PX foram lidos na versão Markdown do repositório, `docs/space-px-desenho-completo.md`, e não no arquivo `.docx` original.
