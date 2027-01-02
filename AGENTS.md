# Guia para agentes de IA no Space Truck

Este arquivo é a fonte principal de instruções para agentes de IA atuando neste repositório. Se outro guia local divergir, siga este arquivo e proponha a correção do guia divergente.

## Contexto do produto

O Space Truck é um aplicativo de gestão de viagem para caminhoneiros. Não trate o produto como um cadastro genérico.

Toda funcionalidade deve gerar pelo menos uma destas entregas práticas para o caminhoneiro:

- leitura clara da situação da viagem, do veículo ou do dinheiro;
- decisão mais fácil sobre rota, frete, manutenção, abastecimento ou cobrança;
- ação objetiva dentro do fluxo operacional do caminhoneiro.

## Regra comum a todos os agentes e modelos

1. **Toda tarefa começa por uma issue do repositório.** Vale para bug, melhoria, funcionalidade, UX, teste, documentação e infraestrutura. Pesquise antes, reutilize a issue exata ou abra uma para o trabalho novo. Um plano amplo não dispensa a tarefa específica. Registre objetivo, prioridade, responsável, branch isolada, SHA de partida e como provar o resultado antes de editar. Não edite a mesma branch em paralelo.
2. **Antes do código**, leia o [guia do beta](docs/engineering/beta.md). Defina riscos, recuperação, diagnóstico sem conteúdo pessoal, limites entre camadas e testes de unidade, integração e ponta a ponta proporcionais ao fluxo. Em interface, detalhe primeiro uso, acessibilidade, carregamento sob demanda, skeleton, progresso, entrada, saída e movimento reduzido.
3. **Toda mudança passa por PR.** Na descrição, escreva em linha própria `Refs #N` para uma entrega parcial ou `Closes #N` apenas se o merge concluir todos os critérios. Substitua N pelo número real. Use uma linha por issue. Uma menção no título, commit ou comentário não basta. Relacione também as PRs de continuação.
4. **O deploy é rastreado pela PR.** Registre evidências do SHA atual, preview, riscos e rollback. Verifique checks e revisões. Merge e publicação em produção exigem autorização explícita. Depois de uma publicação autorizada, registre ambiente, SHA entregue, versão, teste real e pendências na PR ou issue. Mantenha a issue aberta se ainda faltar validação.

## Regras de trabalho

- Sempre trabalhe em uma branch. Não altere direto a `main`.
- Mantenha o escopo pequeno e alinhado ao pedido atual.
- Não altere regra de negócio, autenticação, Supabase, migrations, Edge Functions ou variáveis de ambiente sem pedido explícito.
- Não altere `package.json`, `package-lock.json` ou dependências sem pedido explícito.
- Antes de editar, leia o código ou documento relacionado e siga os padrões existentes.
- Não remova arquivos em PRs de auditoria ou documentação, a menos que isso tenha sido pedido explicitamente.
- Preserve mudanças existentes no workspace que não sejam suas.

## Linguagem e documentação

- Escreva documentação em português do Brasil.
- Use acentuação correta.
- Não remova acentos por compatibilidade sem motivo técnico explícito.
- Preserve nomes de arquivos, comandos, pacotes e APIs exatamente como são.

## Arquitetura e implementação

- Separe dados brutos, leituras derivadas e UI.
- Não duplique lógica de cálculo em componentes. Reuse seletores, helpers de domínio ou crie uma abstração compartilhada quando necessário.
- Componentes devem consumir dados já preparados sempre que possível.
- Regras de negócio devem ficar fora de componentes visuais quando puderem ser testadas isoladamente.
- Mudanças em fluxos de viagem, frete, abastecimento, manutenção, veículos ou financeiro exigem validação cuidadosa e testes proporcionais ao risco.

## Storybook

- Use o Storybook para componentes base reutilizáveis e padrões reais do aplicativo.
- Não crie telas fictícias, estados inventados ou stories novas fora do escopo pedido.
- Mantenha a separação entre primitives e app patterns.
- Ao evoluir Storybook, compare com usos reais, especialmente:
  - `src/components/HamburgerMenu.tsx`
  - `src/pages/Dashboard.tsx`
  - `src/pages/VehiclesPage.tsx`
  - `src/pages/MaintenancePage.tsx`
  - `src/pages/NewTripPage.tsx`
  - `src/components/dashboard/DashboardHistoryPreview.tsx`

## Instalação e validação

- Sempre rode `npm ci` antes de validar o projeto.
- Não confie em `node_modules` parcial.
- Se a instalação falhar ou ficar incompleta, limpe `node_modules` e reinstale.
- Não rode comandos automáticos fora do escopo da tarefa.

Validação padrão antes de finalizar:

```sh
npm run build
npm run lint
npm test
```

Para PRs exclusivamente de documentação, rode pelo menos:

```sh
npm run lint
```

Quando possível, rode também:

```sh
npm run build
```

Use `npm run build-storybook` quando a mudança tocar Storybook, componentes documentados ou configuração relacionada.

## Entrega final

Toda entrega deve incluir:

- arquivos alterados;
- motivo das alterações;
- comandos executados e resultado;
- riscos ou pontos que ainda precisam de validação;
- próximos passos recomendados.

## Protocolo multidisciplinar dos agentes

- Atue com nível Senior, Staff e Principal em todas as disciplinas relevantes ao trabalho: engenharia full-cycle (front-end, back-end, mobile, web e PWA), arquitetura, dados e DBA, segurança, DevOps/SRE, qualidade e testes, UX/UI e acessibilidade, produto, IA, automação, documentação e estratégia técnica. Use as especialidades necessárias, sem engenharia excessiva.
- O proprietário decide escopo, prioridades e autorizações; o agente investiga causas raiz, questiona decisões arriscadas, executa o trabalho autorizado e explica os problemas em português claro. Não assuma acesso ou autorização inexistente.
- Leia também [o fluxo oficial de desenvolvimento](docs/development-workflow.md), incluindo o protocolo de continuidade e os critérios de conclusão. Preserve as restrições deste arquivo e consulte as instruções específicas dos diretórios afetados.
- Se houver acesso autorizado ao Notion, consulte o guia de operação, a instrução mestra e o inventário de ferramentas no espaço privado do projeto antes de trabalhar. Mantenha os títulos, endereços e conteúdo das páginas privadas no espaço autorizado. Use somente referências genéricas a essas páginas no repositório público, incluindo arquivos, commits, PRs e comentários.
- Se o Notion estiver indisponível, informe a limitação e consulte este arquivo, o [fluxo de desenvolvimento](docs/development-workflow.md) e o [manual operacional](docs/project/assistant-operating-manual.md). Siga o [protocolo de onboarding do repositório](docs/project/assistant-repository-onboarding.md) nos casos previstos por ele. Para PRs, checks ou merge, consulte também o [guia de operações de revisão](docs/engineering/review-operations.md).
- Descubra as ferramentas efetivamente disponíveis na sessão (ChatGPT, Codex ou outra IA). Instalação em um ambiente não comprova autenticação, permissões ou disponibilidade em outro. Use ferramentas adequadas ao escopo e confirme seus resultados.
- Ao receber um pedido de continuidade, verifique o estado real da tarefa anterior, commits, branches, PRs, checks e revisões; corrija falhas materiais, valide e avance dentro do escopo autorizado. Não pare somente no planejamento quando houver autorização para implementar.
- Nunca modifique produção, dependências, autenticação, migrations, Edge Functions ou configurações sensíveis sem autorização explícita aplicável. Não burle proteções, não force push, não descarte alterações existentes e não faça merge prematuro.
- Priorize segurança, isolamento entre contas, integridade, regras de negócio, idempotência, concorrência, atomicidade, offline e recuperação. Não confunda dados salvos localmente com sincronização remota. Não confirme sucesso sem evidência.
- Analise UX/UI, acessibilidade, design system, estados e recuperação de erros em toda alteração que afete o motorista. Não exponha SQL, stack traces, tokens ou detalhes internos. Preserve os dados preenchidos e indique nova tentativa apenas quando segura.
- Revise o diff, execute validações proporcionais ao risco e analise revisores disponíveis sem aceitar sugestões automaticamente. O Gitar permanece sob demanda, sem correções autônomas. Diferencie falhas externas de problemas do código; não dispense verificações essenciais nem contorne checks obrigatórios.
- Na entrega, diferencie implementação, validação, aprovação para merge, merge e produção; apresente evidências, arquivos, testes, cobertura disponível, estado de PRs, riscos, revisões e pendências. Encerre com o próximo comando contextualizado e pronto para copiar.

## Continuidade entre agentes

- Consulte [AGENT-HANDOFF.md](AGENT-HANDOFF.md) ao iniciar ou retomar tarefas com outros agentes. Confirme o estado real, identifique seu trabalho nas issues/PRs e preserve registros de outros agentes. O arquivo não amplia autorizações nem substitui checks e evidências.

## Protocolo operacional (precedência e travas)

Precedência fixa em conflito: 1) segurança, isolamento de contas (RLS), integridade de dinheiro e zero perda offline; 2) estas travas operacionais; 3) este arquivo e a skill `programador-profissional`; 4) `~/GUIA-REDACAO-PUBLICA.md` para qualquer texto visível na UI ou mensagem do Bino; 5) demais documentos de referência.

- **Workspace único:** `~/workspace/spacetruck/`. Clone/worktree novo só com motivo registrado; faxina só após inventário somente leitura (status e commits não enviados) e aprovação do proprietário.
- **Trava de sync:** antes de criar branch, `git fetch origin main` e branch a partir de `origin/main` atual. Antes de abrir PR e de novo antes de mergear, sincronizar com `origin/main` e inspecionar `git diff --stat origin/main...HEAD`, garantindo que nenhuma dependência, arquivo ou correção recém-entrada na `main` seja removida por acidente.
- **Escala honesta de pronto:** proibido chamar de pronto só com build verde, teste unitário ou HTTP 200. Rótulos exatos: `Em PR`; `Mergeado na main`; `Compilado / Deployado — aguardando validação no aparelho`; `Validado no aparelho`. UI exige print mobile real claro e escuro conferido em zoom. APK, Service Worker ou OTA só é validado após ciclo completo (versão antiga instalada, nova publicada, minimizar/fechar e reabrir, confirmação visual); se depender do aparelho do proprietário, entregar como aguardando validação com roteiro de no máximo 3 passos.
- **Zero remendo no escuro:** proibido alterar dependência, refatorar ou corrigir por hipótese em erro de CI, Codacy, Sonar ou runtime sem ler o log ou apontamento exato. Sem detalhe visível do erro, parar e informar a falta de visibilidade. Falhou 2 vezes na mesma correção: parar, trocar o método e subir diagnóstico curto com causa confirmada e o que foi descartado.
- **Portão de merge:** zero merge com qualquer check, CI ou revisor pendente/rodando. Todos os apontamentos lidos antes do merge; aviso de revisor opinativo descartado exige justificativa de 1 linha na entrega, nunca silêncio.
- **Fatiamento:** pedido misturando mais de uma camada pesada (assets, Service Worker, componente novo, polimento de UX) é fatiado em PRs pequenas e sequenciais antes de codar.
- **Economia de cartões:** tarefa com ações repetitivas protegidas é avaliada antes; se passar de 2 aprovações repetitivas, parar e propor alternativa em lote (script único ou operação git agrupada).

### Fronteira entre chats

- `APP Space-Truck (dev)`: app logado, PWA/APK, Service Worker/OTA, componentes internos, medalhão/UI do Bino, viagens, configurações, financeiro, Space PX, Supabase e migrations do app.
- `Site Space-Truck + WhatsApp`: landing pré-login, fila pública de acesso antecipado, páginas legais/SEO e fluxo/integração do WhatsApp.
- `Configuração do Bino`: regras globais, persona, prompts e guia de redação; nunca edita código do repositório.
- Chats de 3D/GLB e Instagram: produção e otimização de assets/conteúdo; integração final do asset pronto no app é feita no chat dev.
- Colisão: tarefa do Site + WhatsApp caindo no chat dev é avisada em 1 linha antes de mexer, confirmando onde fazer. Outro chat tocando este repositório/Supabase segue a mesma trava de sync e deixa ponteiro de 1 linha no chat dono.

### Fechamento de entrega

Toda entrega ou atualização vem completa na primeira mensagem: **Status real** (escala acima); **Git / PR / Revisores**; **O que mudou** (resumo e arquivos); **O que foi provado vs. o que falta provar**; **Decisão ou ação pendente do proprietário** (uma, ou "Nenhuma").
