import { createRequire } from "node:module";
import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const quality = require("../../eslint-rules/index.cjs");

const linter = new Linter();

function lint(code: string, filename: string, rules: Record<string, unknown>) {
  return linter.verify(
    code,
    {
      files: ["**/*.{ts,tsx}"],
      languageOptions: { ecmaVersion: 2022, sourceType: "module", parser: tseslint.parser },
      plugins: { quality },
      rules,
    } as never,
    { filename },
  );
}

const maxRule = { "quality/max-lines": ["error", { max: 3 }] };
const consoleRule = { "quality/no-direct-console": "error" };
const dataRule = {
  "quality/no-direct-data-access": [
    "error",
    {
      modules: ["@/integrations/supabase/client"],
      bindings: ["supabase"],
      layers: ["/src/pages/", "/src/components/"],
      extensions: [".tsx"],
    },
  ],
};

describe("quality/max-lines", () => {
  it("respeita a fronteira de linhas", () => {
    expect(lint("const a = 1;\nconst b = 2;\nconst c = 3;", "src/a.ts", maxRule)).toHaveLength(0);
    expect(
      lint("const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;", "src/a.ts", maxRule),
    ).toHaveLength(1);
  });

  it("isenta repasse e tipo, mas conta import com efeito colateral", () => {
    const forwarding = "export { a } from './a';\nexport { b } from './b';\nexport type C = string;\nexport interface D {}";
    expect(lint(forwarding, "src/index.ts", maxRule)).toHaveLength(0);
    const sideEffect = "import './a';\nimport './b';\nimport './c';\nimport './d';";
    expect(lint(sideEffect, "src/index.ts", maxRule)).toHaveLength(1);
  });

  it("não aplica em teste sem includeTests e aplica com includeTests", () => {
    const code = "const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;";
    expect(lint(code, "src/a.test.ts", maxRule)).toHaveLength(0);
    expect(
      lint(code, "src/test/helper.ts", {
        "quality/max-lines": ["error", { max: 3, includeTests: true }],
      }),
    ).toHaveLength(1);
  });
});

describe("quality/no-direct-console", () => {
  it("pega ponto, colchete, globalThis, computado e apelidos", () => {
    expect(lint("console.error('x');", "src/a.ts", consoleRule)).toHaveLength(1);
    expect(lint("console['error']('x');", "src/a.ts", consoleRule)).toHaveLength(1);
    expect(lint("globalThis.console.warn('x');", "src/a.ts", consoleRule)).toHaveLength(1);
    expect(lint("const m = 'error'; console[m]('x');", "src/a.ts", consoleRule)).toHaveLength(1);
    expect(lint("const c = console; c.error('x');", "src/a.ts", consoleRule)).toHaveLength(1);
    expect(lint("const { error } = console; error('x');", "src/a.ts", consoleRule)).toHaveLength(1);
    expect(lint("const logError = console.error; logError('x');", "src/a.ts", consoleRule)).toHaveLength(2);
    expect(lint("let c; c = globalThis.console; c.warn('x');", "src/a.ts", consoleRule)).toHaveLength(1);
    expect(
      lint("const c = console; function check(c: { error(): void }) { c.error(); }", "src/a.ts", consoleRule),
    ).toHaveLength(0);
  });

  it("isenta ajudante em src/test", () => {
    expect(lint("console.error('x');", "src/test/helper.ts", consoleRule)).toHaveLength(0);
  });
});

describe("quality/no-direct-data-access", () => {
  it("pega alias, relativo, dinâmico e reexportação na tela", () => {
    const file = `${process.cwd()}/src/pages/Home.tsx`;
    expect(lint("import { supabase } from '@/integrations/supabase/client';", file, dataRule).map((m) => m.ruleId)).toEqual(["quality/no-direct-data-access"]);
    expect(lint("import { supabase } from '../integrations/supabase/client';", file, dataRule).map((m) => m.ruleId)).toEqual(["quality/no-direct-data-access"]);
    expect(lint("await import('@/integrations/supabase/client');", file, dataRule).map((m) => m.ruleId)).toEqual(["quality/no-direct-data-access"]);
    expect(lint("export { supabase } from '@/integrations/supabase/client';", file, dataRule).map((m) => m.ruleId)).toEqual(["quality/no-direct-data-access"]);
    expect(lint("export * from '../integrations/supabase/client.ts';", file, dataRule).map((m) => m.ruleId)).toEqual(["quality/no-direct-data-access"]);
  });

  it("não pega camada de dados nem ajudante de teste", () => {
    const code = "import { supabase } from '@/integrations/supabase/client';";
    expect(lint(code, "src/lib/data.ts", dataRule)).toHaveLength(0);
    expect(lint(code, "src/test/helper.tsx", dataRule)).toHaveLength(0);
  });
});
