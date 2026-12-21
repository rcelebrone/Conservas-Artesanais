import { NextResponse } from "next/server";
import { listPublicProducts, listActiveIngredients } from "@/services/product-service";
import { NO_STORE_HEADERS } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const ingredientSlug = searchParams.get("ingredient");
    const cursor = searchParams.get("cursor");
    const rawLimit = Number(searchParams.get("limit") ?? "12");
    const limit = Number.isFinite(rawLimit) ? rawLimit : 12;
    const includeIngredients = searchParams.get("includeIngredients") === "true";

    const page = await listPublicProducts({ ingredientSlug, cursor, limit });
    const ingredients = includeIngredients ? await listActiveIngredients() : undefined;

    return NextResponse.json(
      {
        items: page.items,
        nextCursor: page.nextCursor,
        ...(ingredients ? { ingredients } : {}),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar o catálogo de conservas." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
