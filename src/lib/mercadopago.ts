import crypto from "node:crypto";
import {
  MIN_MP_WEBHOOK_SECRET_LENGTH,
  MP_PLACEHOLDER_PREFIXES,
  isPlaceholderSecret,
} from "@/lib/env-placeholders.mjs";
import { sanitizeProviderLogText } from "@/lib/http";

export const MP_WEBHOOK_MAX_AGE_MS = 15 * 60 * 1000;
const MP_API_BASE_URL = "https://api.mercadopago.com";
const MP_TIMEOUT_MS = 10_000;

export function getMercadoPagoAccessToken(
  env: Record<string, string | undefined> = process.env
): string {
  return (env.MERCADO_PAGO_ACCESS_TOKEN ?? "").trim();
}

export function getMercadoPagoWebhookSecret(
  env: Record<string, string | undefined> = process.env
): string {
  return (env.MERCADO_PAGO_WEBHOOK_SECRET ?? "").trim();
}

export function isMercadoPagoConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const token = getMercadoPagoAccessToken(env);
  const webhookSecret = getMercadoPagoWebhookSecret(env);
  if (!token || !webhookSecret) return false;
  if (webhookSecret.length < MIN_MP_WEBHOOK_SECRET_LENGTH) return false;

  return (
    !isPlaceholderSecret(token, MP_PLACEHOLDER_PREFIXES) &&
    !isPlaceholderSecret(webhookSecret, MP_PLACEHOLDER_PREFIXES)
  );
}

export interface VerifyMercadoPagoSignatureParams {
  xSignature: string | null | undefined;
  xRequestId?: string | null | undefined;
  dataId: string | null | undefined;
  secret: string;
  nowMs?: number;
  maxAgeMs?: number | null;
}

export function verifyMercadoPagoSignature({
  xSignature,
  xRequestId,
  dataId,
  secret,
  nowMs = Date.now(),
  maxAgeMs = MP_WEBHOOK_MAX_AGE_MS,
}: VerifyMercadoPagoSignatureParams): boolean {
  const trimmedSecret = secret.trim();
  const normalizedDataId = dataId?.trim().toLowerCase() ?? "";
  if (!trimmedSecret || !xSignature || !normalizedDataId) {
    return false;
  }

  let ts = "";
  let v1 = "";

  for (const rawPart of xSignature.split(",")) {
    const eqIndex = rawPart.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = rawPart.slice(0, eqIndex).trim();
    const val = rawPart.slice(eqIndex + 1).trim();
    if (key === "ts") ts = val;
    if (key === "v1") v1 = val;
  }

  if (!/^\d+$/.test(ts) || !/^[0-9a-f]{64}$/i.test(v1)) {
    return false;
  }

  if (maxAgeMs !== null) {
    const parsedTs = Number(ts);
    const tsMs = ts.length <= 10 ? parsedTs * 1000 : parsedTs;
    if (!Number.isFinite(tsMs) || Math.abs(nowMs - tsMs) > maxAgeMs) {
      return false;
    }
  }

  const manifestParts = [`id:${normalizedDataId};`];
  const reqId = xRequestId?.trim();
  if (reqId) {
    manifestParts.push(`request-id:${reqId};`);
  }
  manifestParts.push(`ts:${ts};`);

  const expectedHex = crypto
    .createHmac("sha256", trimmedSecret)
    .update(manifestParts.join(""))
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const providedBuf = Buffer.from(v1.toLowerCase(), "hex");
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export interface CreatePixPaymentParams {
  accessToken: string;
  amountReais: number;
  description: string;
  externalReference: string;
  idempotencyKey: string;
  expiresAt: Date;
  payerEmail: string;
  payerName?: string | null;
  notificationUrl?: string | null;
}

export interface MercadoPagoPixCreationResult {
  id: string;
  status: string;
  qrCode: string;
  qrCodeBase64: string | null;
  ticketUrl: string | null;
}

export interface MercadoPagoPaymentDetails {
  id: string;
  status: string;
  paymentMethodId: string;
  currencyId: string;
  transactionAmount: number;
  externalReference: string | null;
}

function splitName(fullName?: string | null): { firstName?: string; lastName?: string } {
  const cleaned = fullName?.trim();
  if (!cleaned) return {};
  const [first, ...rest] = cleaned.split(/\s+/);
  return {
    firstName: first?.slice(0, 60),
    lastName: rest.length > 0 ? rest.join(" ").slice(0, 60) : undefined,
  };
}

export class MercadoPagoHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "MercadoPagoHttpError";
  }
}

export function formatMercadoPagoExpiration(date: Date): string {
  if (!Number.isFinite(date.getTime())) {
    throw new Error("Data de expiração Pix inválida.");
  }
  return date.toISOString().replace(/Z$/, "+00:00");
}

function extractMercadoPagoErrorDetail(data: Record<string, unknown> | null): string {
  if (!data) return "";
  const parts: string[] = [];
  if (typeof data.error === "string" && data.error.trim()) {
    parts.push(data.error.trim());
  }
  if (typeof data.message === "string" && data.message.trim()) {
    parts.push(data.message.trim());
  }
  return sanitizeProviderLogText(parts.join(" | "));
}

export async function createMercadoPagoPixPayment(
  params: CreatePixPaymentParams,
  fetchImpl: typeof fetch = fetch
): Promise<MercadoPagoPixCreationResult> {
  const { firstName, lastName } = splitName(params.payerName);
  const body: Record<string, unknown> = {
    transaction_amount: Number(params.amountReais.toFixed(2)),
    description: params.description,
    payment_method_id: "pix",
    external_reference: params.externalReference,
    date_of_expiration: formatMercadoPagoExpiration(params.expiresAt),
    payer: {
      email: params.payerEmail,
      ...(firstName ? { first_name: firstName } : {}),
      ...(lastName ? { last_name: lastName } : {}),
    },
  };

  if (params.notificationUrl && params.notificationUrl.startsWith("https://")) {
    body.notification_url = params.notificationUrl;
  }

  const response = await fetchImpl(`${MP_API_BASE_URL}/v1/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": params.idempotencyKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(MP_TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !data || data.id === undefined || data.id === null) {
    const detail = extractMercadoPagoErrorDetail(data);
    throw new MercadoPagoHttpError(
      response.status,
      `Mercado Pago retornou erro HTTP ${response.status} ao criar cobrança Pix.${detail ? ` (${detail})` : ""}`
    );
  }

  const poi = data.point_of_interaction as Record<string, unknown> | undefined;
  const txData = poi?.transaction_data as Record<string, unknown> | undefined;
  const qrCode = typeof txData?.qr_code === "string" ? txData.qr_code.trim() : "";
  if (!qrCode) {
    throw new Error("Mercado Pago não retornou código Pix (qr_code) válido.");
  }

  return {
    id: String(data.id),
    status: typeof data.status === "string" ? data.status : "pending",
    qrCode,
    qrCodeBase64:
      typeof txData?.qr_code_base64 === "string" && txData.qr_code_base64.trim()
        ? txData.qr_code_base64.trim()
        : null,
    ticketUrl:
      typeof txData?.ticket_url === "string" && txData.ticket_url.startsWith("https://")
        ? txData.ticket_url
        : null,
  };
}

export async function getMercadoPagoPayment(
  paymentId: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<MercadoPagoPaymentDetails> {
  const cleanId = paymentId.trim();
  if (!/^[0-9]{1,32}$/.test(cleanId)) {
    throw new Error("Identificador de pagamento Mercado Pago inválido.");
  }

  const response = await fetchImpl(`${MP_API_BASE_URL}/v1/payments/${cleanId}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(MP_TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !data || data.id === undefined || data.id === null) {
    throw new Error(`Mercado Pago retornou erro HTTP ${response.status} ao consultar pagamento.`);
  }

  return {
    id: String(data.id),
    status: typeof data.status === "string" ? data.status : "",
    paymentMethodId: typeof data.payment_method_id === "string" ? data.payment_method_id : "",
    currencyId: typeof data.currency_id === "string" ? data.currency_id : "",
    transactionAmount: Number(data.transaction_amount ?? 0),
    externalReference:
      typeof data.external_reference === "string" ? data.external_reference : null,
  };
}
