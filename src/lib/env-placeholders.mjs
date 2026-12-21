/**
 * Fonte única compartilhada entre `scripts/check-env.mjs`, `src/lib/mercadopago.ts`
 * e `src/lib/admin-auth.ts` para validação determinística de placeholders e comprimentos mínimos.
 */

export const MIN_ADMIN_SECRET_LENGTH = 32;
export const MIN_MP_WEBHOOK_SECRET_LENGTH = 16;

export const ADMIN_PLACEHOLDER_PREFIXES = ["gere-um-segredo-", "seu-", "sua-"];
export const MP_PLACEHOLDER_PREFIXES = [
  "APP_USR-exemplo",
  "APP_USR-seu-",
  "seu-",
  "sua-",
  "gere-",
];

/**
 * @param {string | null | undefined} value
 * @param {readonly string[]} prefixes
 * @returns {boolean}
 */
export function isPlaceholderSecret(value, prefixes) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return prefixes.some((prefix) => trimmed.startsWith(prefix));
}
