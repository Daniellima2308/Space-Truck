// Dependency Cruiser (grátis, open-source, MIT): guarda de arquitetura
// do Space Truck. Valida os imports de src/ contra as regras abaixo —
// dependência circular, arquivo órfão e fronteiras de camada que o
// ESLint e o Knip não impõem. Roda em modo warning-only no primeiro
// ciclo (o workflow usa `|| true`): achado vira alerta no log, não
// reprova a PR; depois de calibrar, vira gate.
//
// Regras calibradas contra a main em 2026-12-11 (todas verdes hoje):
// - `no-circular`: nenhum ciclo de imports.
// - `no-orphans`: todo arquivo é alcançável a partir de main.tsx
//   (ou de um teste); arquivos órfãos apodrecem sem ninguém notar.
// - `no-ui-to-supabase-client`: telas e componentes não importam
//   `src/lib/supabaseClient` direto — acesso a dados passa por
//   hooks/lib; hoje só os testes importam esse arquivo.
// - `no-lib-to-pages`: `src/lib` (regras puras) não importa de
//   `src/pages` — a camada de regra não conhece a tela. (Import de
//   tipo de componente, ex.: `ToastAction` de `@/components/ui/toast`
//   em `operationalFeedback.ts`, é permitido: não é import de página.)
// - `no-domain-to-ui-or-data`: `src/domain/operation` (seletores e
//   resumos puros) não importa de telas, componentes, hooks, contexto
//   ou integrations — só de `@/types` e do próprio `domain`. (Import
//   de `src/lib`, ex.: `tripSummaries` usa `getWeightedTripAverageConsumption`
//   de `@/lib/fueling`, é padrão existente e fica permitido.)

export default {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment:
        "Dependência circular: dois módulos que se importam. Quebra o " +
        "empacotamento e esconde acoplamento — extrair o pedaço comum " +
        "para um terceiro módulo.",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-orphans",
      severity: "warn",
      comment:
        "Arquivo órfão: nada em src/ importa ele. Ou morreu e pode ser " +
        "apagado (o Knip confirma), ou falta ligar ele no fluxo.",
      from: { orphan: true },
      to: {},
    },
    {
      name: "no-ui-to-supabase-client",
      severity: "error",
      comment:
        "Tela/componente não importa o supabaseClient direto. Acesso a " +
        "dados passa por hooks e lib — senão cada tela vira um acesso " +
        "ao banco sem regra.",
      from: { path: "^(src/pages|src/components)" },
      to: { path: "src/lib/supabaseClient" },
    },
    {
      name: "no-lib-to-pages",
      severity: "error",
      comment:
        "Regra pura (src/lib) não importa de tela (src/pages). A camada " +
        "de regra não conhece a UI; se precisar de algo da tela, passar " +
        "por parâmetro.",
      from: { path: "^src/lib" },
      to: { path: "^src/pages" },
    },
    {
      name: "no-domain-to-ui-or-data",
      severity: "error",
      comment:
        "Domínio puro (src/domain) não importa de tela, componente, hook, " +
        "contexto ou integration — só de @/types e do próprio domain. " +
        "Seletor/resumo não pode depender de UI nem de acesso a dados.",
      from: { path: "^src/domain" },
      to: {
        path: "^(src/pages|src/components|src/hooks|src/context|src/integrations)",
      },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: "tsconfig.json",
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
    },
    reporterOptions: {
      err: { highlight: true },
    },
  },
};
