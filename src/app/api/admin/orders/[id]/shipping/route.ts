import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { setOrderShippingSchema } from "@/lib/validators";
import { OrderServiceError, setOrderShippingByAdmin } from "@/services/order-service";
import {
  NO_STORE_HEADERS,
  assertSameOriginMutation,
  readJsonBodyWithLimit,
  resolveAppPublicBaseUrl,
} from "@/lib/http";

const MAX_BODY_BYTES = 8 * 1024;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const originError = assertSameOriginMutation(request);
  if (originError) return originError;

  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const parsed = await readJsonBodyWithLimit(request, MAX_BODY_BYTES, {
    requireJsonContentType: true,
  });
  if (!parsed.ok) return parsed.response;

  const validated = setOrderShippingSchema.safeParse(parsed.body);
  if (!validated.success) {
    return NextResponse.json(
      { error: validated.error.issues[0]?.message ?? "Valor de frete inválido." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { id } = await context.params;
  try {
    const appBaseUrl = resolveAppPublicBaseUrl(request);
    const order = await setOrderShippingByAdmin(id, validated.data.shippingCents, {
      appBaseUrl,
    });
    return NextResponse.json({ order }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof OrderServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Erro ao definir frete do pedido." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
