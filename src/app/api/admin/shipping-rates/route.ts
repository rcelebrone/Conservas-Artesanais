import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { shippingRateUpsertSchema } from "@/lib/validators";
import { listAllShippingRates, upsertShippingRates } from "@/services/shipping-service";
import { NO_STORE_HEADERS, assertSameOriginMutation, readJsonBodyWithLimit } from "@/lib/http";

const MAX_BODY_BYTES = 32 * 1024;

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const rates = await listAllShippingRates();
    return NextResponse.json({ rates }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Erro ao carregar tabela de frete." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(request: Request) {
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

  const validated = shippingRateUpsertSchema.safeParse(parsed.body);
  if (!validated.success) {
    return NextResponse.json(
      { error: validated.error.issues[0]?.message ?? "Dados de frete inválidos." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const rates = await upsertShippingRates(validated.data.rates);
    return NextResponse.json({ rates }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Erro ao salvar tabela de frete." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
