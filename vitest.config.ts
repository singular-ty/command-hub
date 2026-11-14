import { defineConfig } from "vitest/config"
import path from "path"

export default defineConfig({
  // Use the React 17+ automatic JSX runtime so component tests can render .tsx (tsconfig keeps "preserve" for Next).
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    reporters: ["default"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
})
