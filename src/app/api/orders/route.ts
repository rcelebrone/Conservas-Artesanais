import { NextResponse } from "next/server";
import { createOrderSchema } from "@/lib/validators";
import { createOrder, OrderServiceError } from "@/services/order-service";
import {
  NO_STORE_HEADERS,
  extractTrustedClientIp,
  readJsonBodyWithLimit,
  resolveAppPublicBaseUrl,
  sanitizeProviderLogText,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_ORDER_BODY_BYTES = 32 * 1024;

export async function POST(request: Request) {
  const ip = extractTrustedClientIp(request);
  const rl = checkRateLimit(`orders:create:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de pedido. Aguarde alguns segundos." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) },
      }
    );
  }

  const parsedBody = await readJsonBodyWithLimit(request, MAX_ORDER_BODY_BYTES, {
    requireJsonContentType: true,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const validated = createOrderSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0]?.message ?? "Dados do pedido inválidos.";
    return NextResponse.json(
      { error: firstIssue },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const appBaseUrl = resolveAppPublicBaseUrl(request);
    const order = await createOrder(validated.data, { appBaseUrl });
    return NextResponse.json({ order }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof OrderServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    console.error(
      "[api/orders] erro ao criar pedido:",
      sanitizeProviderLogText(err instanceof Error ? err.message : "erro")
    );
    return NextResponse.json(
      { error: "Não foi possível processar seu pedido no momento." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
