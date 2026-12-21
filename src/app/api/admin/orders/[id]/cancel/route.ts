import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { cancelOrderByAdmin, OrderServiceError } from "@/services/order-service";
import { NO_STORE_HEADERS, assertSameOriginMutation } from "@/lib/http";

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

  const { id } = await context.params;
  try {
    const order = await cancelOrderByAdmin(id);
    return NextResponse.json({ order }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof OrderServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Erro ao cancelar pedido." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
