import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import {
  NO_STORE_HEADERS,
  assertSameOriginMutation,
  readJsonBodyWithLimit,
} from "@/lib/http";
import { productInputSchema } from "@/lib/validators";
import { createAdminProduct, listAdminProducts } from "@/services/product-service";

const MAX_PRODUCT_BODY_BYTES = 32 * 1024;

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const items = await listAdminProducts();
    return NextResponse.json({ items }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível listar as conservas." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  const sameOriginErr = assertSameOriginMutation(request);
  if (sameOriginErr) return sameOriginErr;

  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const parsed = await readJsonBodyWithLimit(request, MAX_PRODUCT_BODY_BYTES, {
    requireJsonContentType: true,
  });
  if (!parsed.ok) return parsed.response;

  const validated = productInputSchema.safeParse(parsed.body);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0]?.message ?? "Dados inválidos.";
    return NextResponse.json({ error: firstIssue }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const product = await createAdminProduct(validated.data);
    return NextResponse.json({ product }, { status: 201, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível cadastrar a conserva." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
