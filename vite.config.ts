import { defineConfig } from "vitest/config";

export default defineConfig({
  build: { outDir: "dist", chunkSizeWarningLimit: 1500 },
  test: { include: ["test/**/*.test.ts"], testTimeout: 30000, hookTimeout: 30000 },
});
