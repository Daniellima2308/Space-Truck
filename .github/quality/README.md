# Contratos da PR

As ferramentas ficam num pacote separado. O aplicativo não as carrega. Use o Node da raiz e instale fora da árvore de fontes para que o lint da documentação não leia os manuais das dependências.

```sh
tools="$(mktemp -d)"
cp .github/quality/package*.json "$tools/"
npm ci --prefix "$tools" --ignore-scripts
npm audit --prefix "$tools" --audit-level=high
"$tools/node_modules/.bin/arch-contract" check
"$tools/node_modules/.bin/biome" ci src tests/e2e
"$tools/node_modules/.bin/commitlint" --from origin/main --to HEAD
```

- ArchContract restringe o domínio de operação. O teste negativo é uma importação de tela ou de React num seletor. As versões de Zod e Minimatch fixadas em overrides substituem dependências transitivas com alertas no npm audit. Ao atualizar, confira o caso negativo e o código real.
- Biome verifica fluxo de execução e acessibilidade sem reformatar o projeto. ESLint e Stylelint continuam ativos.
- Commitlint verifica a convenção de commits. O título da PR continua sob a verificação semântica própria.
- O CI executa os testes unitários e de integração do Vitest com envio de cobertura ao Codecov. A execução do Playwright inclui a suíte completa e a verificação de acessibilidade. Knip, Stryker e Dependency Cruiser continuam complementares. Verifique a conclusão de cada etapa, inclusive as informativas.
