import { NextResponse } from "next/server";
import { getActiveShippingRateByUf } from "@/services/shipping-service";
import { VALID_UF_SET } from "@/lib/format";
import { NO_STORE_HEADERS } from "@/lib/http";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const uf = (searchParams.get("uf") ?? "").trim().toUpperCase();

  if (!VALID_UF_SET.has(uf)) {
    return NextResponse.json(
      { error: "Informe uma UF brasileira válida." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const rate = await getActiveShippingRateByUf(uf);
    return NextResponse.json(
      {
        uf,
        configured: Boolean(rate),
        priceCents: rate?.priceCents ?? null,
        label: rate?.label ?? null,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Não foi possível consultar o frete para esta UF." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
