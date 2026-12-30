# Space Truck até o beta

Antes de editar, siga [AGENTS.md](../../AGENTS.md). Esta é a lista de critérios, não um relatório de aprovação. Confira o estado de cada issue no GitHub. Abertura da PR, merge, distribuição e validação no aparelho são marcos distintos.

## Primeiro uso e retorno

- **Site e login (#421)**. Quem está conhecendo o produto precisa conseguir alterar um exemplo, entender quanto sobra e conhecer as limitações sem entregar dados. Quem já usa continua entrando direto. Mantenha o acesso antecipado explícito e a transferência de dados opcional.
- **Permissões (#420)**. Explique o benefício no momento em que ele surge. O pedido do sistema só pode ocorrer após ação consciente. Adiar ou negar não bloqueia o trabalho, não gera insistência e não esconde o alerta na tela.
- **Ativação (#422)**. Compare a entrada pública e a direta pelo login. Peça, sem orientar, que a pessoa simule um trecho, explique o saldo, recuse uma permissão e retome uma viagem. Registre conclusão sem ajuda, tempo, erros e onde parou. Inclua diferentes idades, familiaridade digital e perfis de operação. Teste com o veículo parado.
- **Retenção (#422)**. Separe visita, fila e conta liberada. Meça a primeira viagem entre contas liberadas. Entre os ativados com janela completa, calcule quantos voltam a lançar, consultar saldo ou finalizar uma viagem em outro dia nos primeiros 7 e 30 dias. Exclua contas de teste. Não conte abertura de push como valor entregue. Acompanhe duplicações, erros e desistências como limites. Altere uma hipótese por rodada, sem rastreamento individual por padrão.

Referências de projeto para [primeiro uso interativo](https://developer.apple.com/design/human-interface-guidelines/onboarding) e [permissões em contexto](https://web.dev/articles/permissions-best-practices). Só um teste com o público pode confirmar o efeito na retenção.

## Experiência e movimento em toda a interface

Aplique [Design Motion Principles, de Kyle Zantos](https://github.com/kylezantos/design-motion-principles) em criação e revisão. Priorize resposta rápida no trabalho diário e explicação visual na primeira visita. Registre na PR quais estados foram exercitados e quais não existem naquele fluxo.

| Família | O que verificar com a interface real |
| --- | --- |
| Site, acesso e fila | Exemplo antes da conta, ação principal, retorno, espera, falha e alternativa acessível |
| Painel, veículos, viagens e histórico | Primeira viagem, retorno, carregamento inicial e atualização sem apagar dados já visíveis |
| Frete, despesas e abastecimento | Valor e data legíveis, envio único, falha recuperável, pendência local e reconciliação |
| Manutenção e ferramentas | Unidade, vencimento, justificativa de permissão e escolha reversível |
| Bino, PX, ajuda e perfil | Mídia sob demanda, progresso verdadeiro, cancelamento, erro, vazio, foco e privacidade |

Para cada tela e elemento interativo (#419, #423), carregue sob demanda o que está fora do primeiro uso. Reserve dimensões. Use skeleton próximo ao conteúdo esperado em esperas reais. Exiba estado acessível e texto de progresso, indeterminado quando não houver medida. Diferencie salvo localmente, enviado e confirmado. Preserve formulário e foco durante falhas.

Faça a entrada orientar a leitura e a saída ser mais curta. Prefira opacidade e transformação. Evite atrasar digitação, navegação por teclado ou toques repetidos. Respeite `prefers-reduced-motion` sem perder indicação de estado. Confira 320 px, texto ampliado, teclado, leitor de tela, contraste, temas claro e escuro, sinal fraco e Android real. Em prints, use dados fictícios.

## Verificações antes do código e da publicação

1. Escreva primeiro o cenário de falha e o resultado esperado. Defina como observar regressões sem gravar dados pessoais. Registre como recuperar a operação e como reverter a entrega.
2. Delimite a camada afetada. Preserve ESLint, Dependency Cruiser, Knip e Stryker. Confira a cobertura efetiva de ArchContract, Biome e Commitlint na #417. Uma execução apenas informativa não é um bloqueio. Não silencie falhas.
3. Use Vitest para domínio e integração, Playwright no fluxo real, Codecov para examinar cobertura e Deno ou SQL descartável quando aplicável. Registre comandos, cenários que faltaram e resultado do CI no SHA. Teste concorrência, repetição e isolamento em alterações financeiras.
4. Em observabilidade (#418, #432), use apenas nomes fixos, contagens e tempos. Nada de placa, localização, texto livre, comprovante, URL, token ou identificação de conta. OpenTelemetry é a interface proposta. Compare Sentry, Datadog e New Relic em laboratório antes de ativar um destino. Não envie dados nem habilite serviços externos sem autorização.
5. Confirme issue e PR (#415, #416), revisão, preview e plano de recuperação. Compatibilidade e proteção de dados têm prioridade sobre animações ou prazo.

## Riscos que continuam abertos

- Dinheiro e integridade (#245, #424, #425, #426). Duplicação, data local e retenção dos campos após erro.
- Offline (#427, #428). Exibição da fila, reconciliação e reabertura segura, com APK testado separadamente.
- Recuperação e contratos (#429, #430). Banco descartável e tipos no CI.
- Conversa entre canais (#431). Validar continuidade e confirmação antes de ampliar mídia.
- Acesso e lançamento (#290) e comunidade (#273). Conferir cada critério antes de ampliar o beta.
