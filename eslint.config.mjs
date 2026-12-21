import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      "react/no-danger": "error",
      "@next/next/no-img-element": "off",
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}", "src/hooks/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": "off",
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/mercadopago",
              message: "'@/lib/mercadopago' é exclusivo de servidor.",
            },
            {
              name: "@/lib/db",
              message: "'@/lib/db' é exclusivo de servidor.",
            },
            {
              name: "@/lib/admin-auth",
              message: "'@/lib/admin-auth' é exclusivo de servidor.",
            },
            {
              name: "@/lib/user-auth",
              message: "'@/lib/user-auth' é exclusivo de servidor.",
            },
            {
              name: "@/lib/password",
              message: "'@/lib/password' é exclusivo de servidor.",
            },
            {
              name: "@/lib/mailer",
              message: "'@/lib/mailer' é exclusivo de servidor.",
            },
            {
              name: "@/lib/melhor-envio",
              message: "'@/lib/melhor-envio' é exclusivo de servidor.",
            },
          ],
          patterns: [
            {
              group: ["node:*"],
              message: "Módulos nativos Node ('node:*') são exclusivos de servidor.",
            },
            {
              group: [
                "../**/lib/mercadopago",
                "../**/lib/db",
                "../**/lib/admin-auth",
                "../**/lib/user-auth",
                "../**/lib/password",
                "../**/lib/mailer",
                "../**/lib/melhor-envio",
              ],
              message:
                "Imports relativos para módulos server-only em src/lib são proibidos em código client.",
            },
            {
              group: ["@/services/*", "../**/services/*"],
              allowTypeImports: true,
              message:
                "Serviços de servidor ('@/services/*') não podem ser importados em runtime por componentes/hooks (use apenas 'import type').",
            },
          ],
        },
      ],
    },
  },
  {
    ignores: [".next/**", "node_modules/**", "DotAgents/**", "coverage/**"],
  },
];

export default eslintConfig;
