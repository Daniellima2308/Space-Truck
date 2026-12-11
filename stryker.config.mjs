// StrykerJS (grátis, open-source, Apache 2.0): mutation testing.
// Ele muda o código de propósito (troca `>` por `>=`, `true` por
// `false`, tira um `&&` etc.) e vê se os testes pegam. É a única forma
// de saber se os testes são bons de verdade ou só passam — o Codecov
// mede cobertura (quanto código os testes tocam), o Stryker mede se
// os testes detectam bug.
//
// Escopo inicial ESTREITO, de propósito (2026-12-11): só 3 arquivos
// puros e bem testados, com testes dedicados em src/test:
// - src/lib/freightStatus.ts (freightStatus.test.ts)
// - src/lib/calculations.ts (calculations.formatDate/trip-km.test.ts)
// - src/domain/operation/financialSummaries.ts (domain.operation.test.ts)
// A corrida completa do repo é lenta; na PR o workflow roda só os
// arquivos mudados (ver .github/workflows/stryker.yml). Ampliar o
// escopo aos poucos, arquivo a arquivo, medindo o tempo.
//
// Thresholds com break BAIXO no primeiro ciclo (30%): o Stryker
// avisa, não reprova a PR — o workflow usa `continue-on-error`.
// Subir o break só depois de calibrar em PRs reais.
//
// SEM `checkers: ["typescript"]`, de propósito: o checker roda o
// `tsc` do projeto inteiro e trava na inicialização por erros
// pré-existentes em arquivos de teste (ex.: `toBeInTheDocument`
// sem tipagem no contexto do Stryker, `TollPoint` incompleto em
// tollEngine.test.ts). Sem checker, o Stryker confia só nos testes
// para matar mutantes — validado localmente em 2026-12-11:
// freightStatus.ts, 81,82% (54 mortos, 12 sobreviventes, 0 erros),
// 4m18s. Reavaliar o checker quando os erros de `tsc` nos testes
// forem resolvidos.

export default {
  testRunner: "vitest",
  reporters: ["clear-text", "progress", "html"],
  coverageAnalysis: "perTest",
  mutate: [
    "src/lib/freightStatus.ts",
    "src/lib/calculations.ts",
    "src/domain/operation/financialSummaries.ts",
  ],
  thresholds: { high: 70, low: 50, break: 30 },
  timeouts: { test: 30000 },
};
