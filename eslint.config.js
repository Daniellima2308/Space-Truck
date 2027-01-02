import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

import quality from "./eslint-rules/index.cjs";

const testFiles = [
  "**/*{.,-}{test,spec}.{js,jsx,ts,tsx,mjs,cjs,mts,cts}",
  "**/{__tests__,__mocks__,fixtures,mocks}/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}",
  "src/test/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}",
];

export default tseslint.config(
  { ignores: ["./dist/**", "./storybook-static/**", "./coverage/**"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    files: ["src/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}"],
    plugins: { quality },
    rules: {
      "quality/max-lines": ["warn", { max: 350 }], // baseline: 50 violations (burndown opção B: teto 800, 14 gigantes como dívida)
      // Burndown opção B: zerado em 2027-01-02 (30 -> 0) e promovido a
      // "error" como catraca: console direto novo quebra o lint.
      "quality/no-direct-console": [
        "error",
        { logger: "logger de @/lib/logger" },
      ],
      // Burndown opção B: zerado em 2027-01-02 (12 -> 0) e promovido a
      // "error" como catraca: acesso direto novo quebra o lint.
      "quality/no-direct-data-access": [
        "error",
        {
          modules: ["@/integrations/supabase/client"],
          bindings: ["supabase"],
          layers: ["/src/pages/", "/src/components/"],
          extensions: [".tsx"],
        },
      ],
    },
  },
  {
    // O adaptador de log é o único arquivo autorizado a usar console.
    files: ["src/lib/logger.ts"],
    plugins: { quality },
    rules: {
      "quality/no-direct-console": "off",
    },
  },
  {
    files: testFiles,
    plugins: { quality },
    rules: {
      "quality/max-lines": ["warn", { max: 350, includeTests: true }],
    },
  },
  {
    files: ["eslint-rules/**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { module: "readonly", require: "readonly" },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
);
