import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// Validate the same resolved environment that Vite embeds into the client.
// An unset value preserves the legacy compatibility phase.
function validateReceiptReferenceFormat(): Plugin {
  return {
    name: "validate-receipt-reference-format",
    apply: "build",
    configResolved(config) {
      const format = config.env.VITE_RECEIPT_REFERENCE_FORMAT;
      if (format !== undefined && format !== "legacy-url" && format !== "canonical") {
        throw new Error("VITE_RECEIPT_REFERENCE_FORMAT inválido. Use legacy-url ou canonical, ou deixe a variável ausente.");
      }
    },
  };
}

export default defineConfig({
  server: {
    host: "0.0.0.0",
    port: 5000,
    allowedHosts: true,
    strictPort: true,
    hmr: {
      overlay: false,
    },
  },
  plugins: [validateReceiptReferenceFormat(), react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
