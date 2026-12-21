import { NextResponse } from "next/server";
import { getOrderByAccessToken } from "@/services/order-service";
import { NO_STORE_HEADERS } from "@/lib/http";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token || token.length < 16) {
    return NextResponse.json(
      { error: "Pedido não encontrado." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const order = await getOrderByAccessToken(token);
    if (!order) {
      return NextResponse.json(
        { error: "Pedido não encontrado." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json({ order }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Erro ao consultar o pedido." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
