import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Same alias as tsconfig.json "paths": "@/*" -> project root.
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Safety net only: logic must never depend on the process timezone (ADR 0010).
    env: { TZ: "Asia/Singapore" },
  },
});
