import { NextResponse } from "next/server";
import {
  getMercadoPagoWebhookSecret,
  isMercadoPagoConfigured,
  verifyMercadoPagoSignature,
} from "@/lib/mercadopago";
import {
  NO_STORE_HEADERS,
  readJsonBodyWithLimit,
  resolveAppPublicBaseUrl,
  sanitizeProviderLogText,
} from "@/lib/http";
import { processMercadoPagoPaymentWebhook } from "@/services/order-service";

const MAX_WEBHOOK_BYTES = 64 * 1024;

export async function POST(request: Request) {
  if (!isMercadoPagoConfigured()) {
    return NextResponse.json(
      { error: "Webhook indisponível." },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = await readJsonBodyWithLimit(request, MAX_WEBHOOK_BYTES);
  if (!parsed.ok) {
    return parsed.response;
  }

  const url = new URL(request.url);
  const body = (parsed.body ?? {}) as Record<string, unknown>;
  const dataObj =
    body.data && typeof body.data === "object"
      ? (body.data as Record<string, unknown>)
      : null;

  const dataIdFromQuery = url.searchParams.get("data.id") ?? url.searchParams.get("id");
  const dataIdFromBody =
    dataObj && (typeof dataObj.id === "string" || typeof dataObj.id === "number")
      ? String(dataObj.id)
      : null;
  const dataId = dataIdFromQuery ?? dataIdFromBody;

  const secret = getMercadoPagoWebhookSecret();
  const validSignature = verifyMercadoPagoSignature({
    xSignature: request.headers.get("x-signature"),
    xRequestId: request.headers.get("x-request-id"),
    dataId,
    secret,
  });

  if (!validSignature || !dataId) {
    return NextResponse.json(
      { error: "Assinatura inválida." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const eventType = String(body.type ?? url.searchParams.get("type") ?? "").toLowerCase();
  if (eventType && eventType !== "payment") {
    return NextResponse.json({ received: true, ignored: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  try {
    const appBaseUrl = resolveAppPublicBaseUrl(request);
    const result = await processMercadoPagoPaymentWebhook(dataId, { appBaseUrl });
    return NextResponse.json({ received: true, ...result }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error(
      "[webhook/mercadopago] erro:",
      sanitizeProviderLogText(err instanceof Error ? err.message : "erro")
    );
    return NextResponse.json(
      { error: "Falha ao processar notificação." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
