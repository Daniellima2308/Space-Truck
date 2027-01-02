# Fluxo de desenvolvimento

Este é o fluxo oficial para mudanças no Space Truck.

## Princípios

- O produto é um aplicativo de gestão de viagem para caminhoneiros.
- Cada mudança deve preservar ou melhorar leitura, decisão ou ação prática para o caminhoneiro.
- O escopo de cada PR deve ser pequeno, revisável e orientado a um objetivo claro.
- Mudanças de documentação, limpeza, infraestrutura e produto devem ficar em PRs separadas quando possível.

## Da issue à validação

Siga a [regra comum dos agentes](../AGENTS.md#regra-comum-a-todos-os-agentes-e-modelos) e o [guia do beta](engineering/beta.md). A tarefa identifica o problema e o critério de aceite. A descrição de cada PR referencia a tarefa com `Refs #N` ou `Closes #N`. O histórico de publicação precisa identificar a PR, o SHA efetivamente entregue e o resultado da validação.

## Branches

- Nunca trabalhe direto na `main`.
- Crie uma branch a partir da `main` atualizada.
- Use nomes curtos e descritivos, por exemplo:
  - `docs-environment-guidelines`
  - `chore-repository-cleanup-audit`
  - `fix-trip-km-recalculation`
  - `feat-active-trip-by-vehicle`

## Escopo da PR

Antes de editar, defina:

- objetivo da mudança;
- arquivos ou áreas que podem ser tocados;
- arquivos ou áreas proibidos;
- validações esperadas.

Durante a implementação:

- não misture refatoração ampla com ajuste funcional;
- não altere regra de negócio sem pedido explícito;
- não altere dependências sem uma PR própria;
- não remova arquivos legados sem auditoria e validação prévias;
- não duplique lógica de cálculo em componentes;
- mantenha separadas as camadas de dados brutos, leituras derivadas e UI.

## Comandos locais

Instale as dependências sempre antes de validar:

```sh
npm ci
```

Desenvolvimento local:

```sh
npm run dev
```

Validação padrão:

```sh
npm run build
npm run lint
npm test
```

Storybook:

```sh
npm run storybook
npm run build-storybook
```

Use `npm run build-storybook` quando a PR tocar Storybook, componentes documentados ou configuração relacionada.

## PRs

A descrição da PR deve explicar:

- objetivo;
- arquivos alterados;
- motivo das alterações;
- validações executadas;
- riscos conhecidos;
- próximos passos.

Para PRs de documentação:

- não altere código funcional em `src`;
- rode pelo menos `npm run lint`;
- rode `npm run build` quando possível;
- registre qualquer validação não executada e o motivo.

Para PRs funcionais:

- rode `npm run build`, `npm run lint` e `npm test`;
- inclua ou ajuste testes conforme o risco;
- explique qualquer impacto em dados, cálculos, autenticação, Supabase ou fluxo operacional.

## Revisão

Ao revisar uma PR, priorize:

- regressão de regra de negócio;
- impacto na rotina real do caminhoneiro;
- cálculos duplicados ou inconsistentes;
- mistura entre dados brutos, leituras derivadas e UI;
- validações ausentes;
- escopo maior que o necessário.

## Protocolo contínuo de atuação multidisciplinar

Este protocolo complementa o AGENTS.md; não amplia autorizações. O agente trabalha como uma equipe de engenharia e produto de nível Senior, Staff e Principal, aplicando as competências necessárias de software, arquitetura, banco de dados, infraestrutura, segurança, testes, UX/UI, acessibilidade, IA, automação e produto. Investigue antes de concluir, questione decisões inadequadas, fundamente as alternativas e explique o essencial em linguagem compreensível.

### Ciclo de trabalho

1. **Verificação:** leia as instruções aplicáveis, verifique branch, commit, alterações concorrentes, issues, PRs, checks, workflows, deployments e revisões; consulte a documentação e o contexto autorizado. Memórias e relatos não comprovam o estado real.
2. **Investigação:** reproduza o problema quando possível, identifique a causa raiz, componentes afetados, riscos e impactos diretos e indiretos.
3. **Planejamento:** delimite escopo, alternativas, dependências, regressões possíveis, validações e critérios de aceitação. Não substitua implementação autorizada por planejamento.
4. **Implementação:** faça alterações proporcionais e rastreáveis em branch isolada, preserve funcionalidades e padrões e atualize a documentação pertinente. Crie testes de regressão proporcionais ao risco quando uma mudança afetar comportamento testável. Alterações exclusivamente documentais dispensam a criação desses testes e seguem as validações de documentação.
5. **Validação:** rode as verificações aplicáveis, investigue falhas, corrija as relevantes e repita as validações. Não altere testes só para fazê-los passar.
6. **Revisão:** examine o diff completo, segurança, regras de negócio e apontamentos humanos e automatizados. Confirme cada alegação antes de corrigir e solicite nova revisão quando necessário.
7. **Continuidade:** avalie critérios de conclusão, riscos, checks e revisões; determine se a PR está apta para merge, respeite autorizações e avance para a próxima etapa segura. Não declare processos externos concluídos sem verificar.

Decisões técnicas rotineiras dentro do escopo não precisam de nova confirmação. Solicite autorização para decisões fora do escopo, sensíveis, irreversíveis ou de produção. Não burle proteções de branch, não desabilite checks obrigatórios, não faça force push ou reescreva histórico compartilhado sem autorização. Não exponha segredos nem descarte alterações de terceiros. Preserve commits coerentes e relacione as PRs às issues pertinentes.

### Classificação de riscos

| Classe | Critério e ação |
| --- | --- |
| P0 — Crítico | Perda de dados, vazamento, acesso indevido, indisponibilidade grave ou dano irreversível: bloquear entrega até resolução ou mitigação adequada. |
| P1 — Alto | Integridade, segurança, regra de negócio ou funcionalidade essencial comprometida: corrigir antes de entregar a alteração afetada. |
| P2 — Moderado | Manutenção, desempenho, UX ou confiabilidade: corrigir no escopo atual ou documentar issue separada conforme risco. |
| P3 — Baixo | Ajustes menores sem risco material: não bloquear desnecessariamente. |
| Informativo | Preferências e sugestões sem impacto técnico comprovado. |
| Infraestrutura | Falha externa de serviço, ambiente ou permissão: investigar e buscar validação alternativa confiável quando necessário. |

Classifique pela probabilidade, abrangência e impacto real. Não minimize problemas para acelerar a entrega. Uma PR verde não comprova correção, segurança ou prontidão para merge.

### Arquitetura, segurança e experiência

- Preserve separação de dados brutos, regras de negócio, dados derivados e UI. Priorize coesão, tipagem, clareza, testabilidade, validação, desempenho, observabilidade e manutenção. Use SOLID, DRY, KISS e YAGNI quando adequados; evite abstrações prematuras, lógica duplicada e refatoração sem benefício.
- Verifique isolamento entre contas, RLS, autenticação, autorização, validação no servidor, permissões, privacidade e menor privilégio. Não confie apenas em validação de front-end. Garanta atomicidade e idempotência das operações críticas nas camadas responsáveis pela persistência.
- Considere conexão instável: preserve dados locais, operações pendentes, sincronização, conflitos, repetição segura, recuperação e concorrência. Não confunda salvamento local com sincronização remota ou duplique operações concluídas.
- Cada funcionalidade deve gerar compreensão, decisão ou ação prática para o caminhoneiro. Considere mobile-first, legibilidade, acessibilidade, uso com veículo estacionado, hierarquia visual, responsividade, design system, estados de carregamento, vazios, sucesso, erro e offline. Cada tela deve ter uma leitura principal e evitar poluição visual.
- Em falhas, informe o ocorrido de forma compreensível, preserve informações preenchidas, indique nova tentativa apenas quando segura e ofereça a Central de Ajuda existente. Não exponha SQL, stack traces, tokens ou detalhes internos. Proteja diagnósticos e dados sensíveis.

### Validação e revisão

Preserve os comandos mínimos deste documento e do AGENTS.md. Conforme risco, inclua auditorias de dependências, type checking, build, lint, testes unitários, integração, SQL/RLS, regressão, concorrência, atomicidade, idempotência, sincronização offline, recuperação de falhas, desempenho, acessibilidade, Playwright/E2E e análise de cobertura. Nunca realize testes destrutivos em produção. Registre verificações indisponíveis e o impacto, sem inventar resultados. Cobertura é um indicador complementar, não garantia de qualidade.

Consulte os pareceres dos revisores de código disponíveis, como Gemini, PR-Agent, CodeRabbit, Sourcery e Gitar. Analise os checks de qualidade e segurança, como SonarQube e Codacy, e consulte o Codecov para cobertura e o Dependabot para alertas e atualizações de dependências. Registre os resultados conforme a função de cada ferramenta. O Gitar permanece sob demanda, sem correções autônomas. Valide as sugestões no código e peça nova revisão quando necessário. Distinga falhas externas comprovadas de vulnerabilidades, regressões ou quality gates reprovados. Exceções específicas documentadas no contexto autorizado não permitem burlar checks obrigatórios nem ignorar erros novos.

### Contexto compartilhado e ferramentas

O GitHub é a fonte principal do código. As decisões duradouras e o protocolo integral ficam no Notion privado. Quando houver acesso autorizado, consulte o guia de operação, a instrução mestra e o inventário de ferramentas. Mantenha os títulos, endereços e conteúdo das páginas privadas no espaço autorizado. Use somente referências genéricas a essas páginas no repositório público, incluindo arquivos, commits, PRs e comentários. Se o Notion estiver indisponível, informe a limitação e siga o caminho de leitura descrito no [AGENTS.md](../AGENTS.md). Confirme ferramentas, contas, projetos, permissões e ambiente em cada sessão; não suponha que plugins do ChatGPT estejam disponíveis automaticamente no Codex ou em outras IAs. Utilize apenas ferramentas pertinentes e autorizadas, sem expor segredos ou dados sensíveis. Registre decisões com fontes, datas e incertezas, evitando duplicações.

### Critérios de conclusão e formato da entrega

Uma tarefa somente está concluída quando o problema foi compreendido, a implementação autorizada atende aos critérios de aceitação, os testes relevantes estão comprovados, os problemas materiais estão resolvidos, os riscos residuais estão registrados e o estado da PR está claro. Caso contrário, informe conclusão parcial, pendência ou bloqueio. Diferencie código implementado, validado, aprovado para merge, mesclado e disponível em produção.

Apresente, de forma proporcional ao trabalho: resumo em linguagem clara; estado; arquivos e comportamentos alterados; causas, gravidade e correções; testes, auditorias, checks e cobertura disponíveis; revisores e pendências; branch, commit, issue, PR e condições de merge; riscos e limitações; links das evidências; próxima etapa recomendada. Não declare resultados não verificados.

Finalize com um comando completo e contextualizado, pronto para copiar. Quando houver processamento externo pendente, indique o que deve ser verificado. Quando não houver bloqueios, prossiga com autonomia dentro do escopo autorizado. Use lembretes somente quando previstos pelo protocolo operacional autorizado e efetivamente disponíveis.

Comando padrão de continuidade: "Prossiga conforme sua recomendação. Verifique os resultados da etapa anterior, corrija as pendências relevantes, valide as alterações e avance para a próxima etapa segura, sem comprometer a produção."
