#!/usr/bin/env node
/**
 * Validação determinística de variáveis de ambiente obrigatórias em produção.
 * Em ambientes locais/CI sem .env completo, valida formato apenas das variáveis presentes.
 */
import {
  MIN_ADMIN_SECRET_LENGTH,
  MIN_MP_WEBHOOK_SECRET_LENGTH,
  ADMIN_PLACEHOLDER_PREFIXES,
  MP_PLACEHOLDER_PREFIXES,
  isPlaceholderSecret,
} from "../src/lib/env-placeholders.mjs";

const env = process.env;
const isStrictProd = env.NODE_ENV === "production" && env.CI !== "true";
const errors = [];

const adminSecret = (env.ADMIN_SESSION_SECRET ?? "").trim();
if (adminSecret) {
  if (adminSecret.length < MIN_ADMIN_SECRET_LENGTH) {
    errors.push(`ADMIN_SESSION_SECRET deve ter pelo menos ${MIN_ADMIN_SECRET_LENGTH} caracteres.`);
  }
  if (isPlaceholderSecret(adminSecret, ADMIN_PLACEHOLDER_PREFIXES)) {
    errors.push("ADMIN_SESSION_SECRET contém valor placeholder.");
  }
} else if (isStrictProd) {
  errors.push("ADMIN_SESSION_SECRET é obrigatório em produção.");
}

const mpToken = (env.MERCADO_PAGO_ACCESS_TOKEN ?? "").trim();
if (mpToken && isPlaceholderSecret(mpToken, MP_PLACEHOLDER_PREFIXES)) {
  errors.push("MERCADO_PAGO_ACCESS_TOKEN contém valor placeholder.");
}

const mpWebhook = (env.MERCADO_PAGO_WEBHOOK_SECRET ?? "").trim();
if (mpWebhook) {
  if (mpWebhook.length < MIN_MP_WEBHOOK_SECRET_LENGTH) {
    errors.push(
      `MERCADO_PAGO_WEBHOOK_SECRET deve ter pelo menos ${MIN_MP_WEBHOOK_SECRET_LENGTH} caracteres.`
    );
  }
  if (isPlaceholderSecret(mpWebhook, MP_PLACEHOLDER_PREFIXES)) {
    errors.push("MERCADO_PAGO_WEBHOOK_SECRET contém valor placeholder.");
  }
}

const melhorEnvioToken = (env.MELHOR_ENVIO_TOKEN ?? "").trim();
if (melhorEnvioToken && isPlaceholderSecret(melhorEnvioToken, ADMIN_PLACEHOLDER_PREFIXES)) {
  errors.push("MELHOR_ENVIO_TOKEN contém valor placeholder.");
}

const appPublicUrl = (env.APP_PUBLIC_URL ?? "").trim();
if (appPublicUrl) {
  let validHttpsOrigin = false;
  try {
    const parsed = new URL(appPublicUrl);
    validHttpsOrigin = parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    validHttpsOrigin = false;
  }
  if (!validHttpsOrigin) {
    errors.push("APP_PUBLIC_URL deve ser uma URL HTTPS válida sem credenciais.");
  }
} else if (isStrictProd) {
  errors.push("APP_PUBLIC_URL é obrigatório em produção.");
}

if (errors.length > 0) {
  console.error("❌ Falha em check:env:\n- " + errors.join("\n- "));
  process.exit(1);
}

console.log("✅ check:env aprovado.");
