import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import {
  NO_STORE_HEADERS,
  assertSameOriginMutation,
  readJsonBodyWithLimit,
} from "@/lib/http";
import { productUpdateSchema } from "@/lib/validators";
import { deleteAdminProduct, updateAdminProduct } from "@/services/product-service";

const MAX_PRODUCT_BODY_BYTES = 32 * 1024;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const sameOriginErr = assertSameOriginMutation(request);
  if (sameOriginErr) return sameOriginErr;

  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const parsed = await readJsonBodyWithLimit(request, MAX_PRODUCT_BODY_BYTES, {
    requireJsonContentType: true,
  });
  if (!parsed.ok) return parsed.response;

  const validated = productUpdateSchema.safeParse(parsed.body);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0]?.message ?? "Dados inválidos.";
    return NextResponse.json({ error: firstIssue }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const product = await updateAdminProduct(id, validated.data);
    if (!product) {
      return NextResponse.json(
        { error: "Conserva não encontrada." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json({ product }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível atualizar a conserva." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const sameOriginErr = assertSameOriginMutation(request);
  if (sameOriginErr) return sameOriginErr;

  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const result = await deleteAdminProduct(id);
    if (!result.deleted) {
      return NextResponse.json(
        { error: "Conserva não encontrada." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível remover a conserva." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
