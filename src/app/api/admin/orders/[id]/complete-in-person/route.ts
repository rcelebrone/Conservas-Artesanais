import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import {
  NO_STORE_HEADERS,
  assertSameOriginMutation,
  resolveAppPublicBaseUrl,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import { orderIdSchema } from "@/lib/validators";
import { completeOrderInPersonByAdmin, OrderServiceError } from "@/services/order-service";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    const validatedId = orderIdSchema.safeParse(id);
    if (!validatedId.success) {
      return NextResponse.json(
        { error: validatedId.error.issues[0]?.message ?? "ID de pedido inválido." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const actorRl = checkRateLimit(
      `admin:orders:in-person:${session.sub}`,
      20,
      5 * 60_000
    );
    if (!actorRl.allowed) {
      return NextResponse.json(
        { error: "Muitas operações em sequência. Aguarde alguns minutos." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(actorRl.retryAfterSeconds) },
        }
      );
    }

    const result = await completeOrderInPersonByAdmin(validatedId.data, {
      appBaseUrl: resolveAppPublicBaseUrl(request),
    });

    return NextResponse.json(
      { order: result.order, emailSent: result.emailSent },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof OrderServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Erro ao concluir pedido presencialmente." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
