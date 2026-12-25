import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["lcov", "text", "json-summary"],
      reportsDirectory: "coverage",
      include: [
        "src/**/*.{ts,tsx}",
        // Módulo de quota das Edge Functions: é TS puro e testado pelo
        // Vitest, mas vive fora de src/ — sem esta linha a cobertura dele
        // não entra no relatório e o Sonar/Codecov o contam como 0%.
        "supabase/functions/_shared/rateLimit.ts",
        "supabase/functions/_shared/bino/conversation.ts",
        "supabase/functions/_shared/bino/context.ts",
        "supabase/functions/_shared/bino/orchestrator.ts",
        "supabase/functions/_shared/bino/dates.ts",
        "supabase/functions/_shared/bino/station.ts",
        "supabase/functions/_shared/bino/copy.ts",
        "supabase/functions/_shared/bino/rules.ts",
        "supabase/functions/_shared/bino/stationIdentity.ts",
        "supabase/functions/_shared/whatsapp.ts",
      ],
      exclude: [
        "src/**/*.{test,spec}.{ts,tsx}",
        "src/test/**",
        "src/vite-env.d.ts",
      ],
    },
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
});
