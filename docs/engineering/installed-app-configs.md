# Configurações dos apps instalados

Este documento registra as configurações versionadas adicionadas para apps já instalados no Space Truck.

## Objetivo

Reduzir configuração invisível em painéis externos e deixar regras importantes dentro do repositório, revisáveis por PR.

## Configurações adicionadas nesta etapa

| Ferramenta | Arquivo | Função | Decisão |
| --- | --- | --- | --- |
| DeepSource | `.deepsource.toml` | Análise JavaScript/TypeScript/React e secrets | Declarar React, TypeScript, Vitest e excluir artefatos gerados. |
| Renovate | `renovate.json` | Atualização de GitHub Actions pinadas por SHA | Focar somente em `github-actions` para não duplicar o Dependabot em npm. |
| Dependabot | `.github/dependabot.yml` | Atualização de dependências npm | Manter npm no Dependabot e remover GitHub Actions para evitar PRs duplicadas. |

> Bito foi removido em 2026-12-11: o plano grátis só resume PR e o
> review linha a linha é pago. O `.bito.yaml` foi apagado. Ver
> `docs/engineering/revisores-stack.md`.

## Divisão de responsabilidades

### Dependabot

Dependabot continua responsável por dependências npm do app:

- `dependencies`;
- `devDependencies`;
- agrupamento de produção e desenvolvimento;
- janela semanal na segunda-feira de manhã.

### Renovate

Renovate fica responsável por GitHub Actions:

- atualização de Actions pinadas por SHA;
- agrupamento de updates menores/patch/digest;
- major updates separadas;
- sem automerge por enquanto;
- dashboard de dependências para revisão manual.

Essa divisão evita dois robôs abrindo PRs para a mesma coisa.

## Política para Bito — removido em 2026-12-11

O Bito foi descartado: o plano gratuito atual só cobre resumos de PR
por IA e o review linha a linha exige plano pago. O `.bito.yaml` foi
apagado nesta esteira. Não recriar o arquivo sem reavaliar o plano
vigente na página do fornecedor.

## Política para DeepSource

DeepSource deve complementar Sonar, Codacy, Semgrep e Snyk sem duplicar tudo.

Configuração escolhida:

- analyzer `javascript` com React;
- dialect `typescript`;
- ambientes `browser`, `nodejs` e `vitest`;
- analyzer `secrets` ativo;
- exclusão de `coverage`, `dist`, `storybook-static` e tipos gerados do Supabase.

## Próximos passos

- Observar a primeira PR depois do merge para ver se DeepSource e Renovate reconhecem os arquivos.
- Ajustar o inventário mestre se algum bot sugerir naming ou configuração mais precisa.
- Ativar o PR-Agent self-hosted (workflow `.github/workflows/pr-agent.yml`) — feito nesta esteira.
- Avaliar hardening futuro da Supabase CLI, fixando versão em vez de `latest`.
