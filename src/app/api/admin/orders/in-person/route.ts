import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import {
  NO_STORE_HEADERS,
  assertSameOriginMutation,
  readJsonBodyWithLimit,
  resolveAppPublicBaseUrl,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import { createInPersonOrderSchema } from "@/lib/validators";
import { createInPersonOrder, OrderServiceError } from "@/services/order-service";

const MAX_BODY_BYTES = 16 * 1024;

export async function POST(request: Request) {
  const originError = assertSameOriginMutation(request);
  if (originError) return originError;

  try {
    const session = await getAdminSession();
    if (!session) {
      return NextResponse.json(
        { error: "Não autorizado." },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const actorRl = checkRateLimit(
      `admin:orders:in-person:${session.sub}`,
      20,
      5 * 60_000
    );
    if (!actorRl.allowed) {
      return NextResponse.json(
        { error: "Muitas vendas presenciais registradas em sequência. Aguarde alguns minutos." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(actorRl.retryAfterSeconds) },
        }
      );
    }

    const parsed = await readJsonBodyWithLimit(request, MAX_BODY_BYTES, {
      requireJsonContentType: true,
    });
    if (!parsed.ok) return parsed.response;

    const validated = createInPersonOrderSchema.safeParse(parsed.body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Dados inválidos para venda presencial." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const targetRl = checkRateLimit(
      `admin:orders:in-person:mail:${validated.data.customerEmail}`,
      5,
      5 * 60_000
    );
    if (!targetRl.allowed) {
      return NextResponse.json(
        { error: "Muitos registros recentes para este e-mail. Aguarde alguns minutos." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(targetRl.retryAfterSeconds) },
        }
      );
    }

    const result = await createInPersonOrder(validated.data, {
      appBaseUrl: resolveAppPublicBaseUrl(request),
    });

    return NextResponse.json(
      { order: result.order, emailSent: result.emailSent },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof OrderServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Erro ao registrar venda presencial." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
