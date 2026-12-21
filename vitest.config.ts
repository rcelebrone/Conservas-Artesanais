import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    include: ["tests/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: [
        "src/lib/**/*.ts",
        "src/lib/env-placeholders.mjs",
        "src/services/**/*.ts",
        "src/app/api/orders/**/*.ts",
        "src/app/api/webhooks/**/*.ts",
        "src/app/api/products/**/*.ts",
        "src/app/api/shipping/**/*.ts",
        "src/app/api/admin/auth/**/*.ts",
        "src/app/api/admin/orders/in-person/**/*.ts",
        "src/app/api/admin/orders/[id]/complete-in-person/**/*.ts",
        "src/app/api/admin/settings/**/*.ts",
        "src/app/api/admin/users/**/*.ts",
        "src/components/admin/AdminUsersManager.tsx",
        "src/components/admin/AdminOrdersManager.tsx",
      ],
      exclude: ["src/lib/db.ts", "src/lib/mailer.ts", "**/*.d.ts"],
      thresholds: {
        lines: 85,
        statements: 85,
        functions: 80,
        branches: 75,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
