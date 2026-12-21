import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { listAdminOrders } from "@/services/order-service";
import { NO_STORE_HEADERS } from "@/lib/http";

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const orders = await listAdminOrders();
    return NextResponse.json({ orders }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Erro ao listar pedidos." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
