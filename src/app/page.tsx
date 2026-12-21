import { StorefrontShell } from "@/components/StorefrontShell";
import {
  listActiveIngredients,
  listPublicProducts,
  type PublicIngredient,
  type PublicProductDTO,
} from "@/services/product-service";
import { getOrderByAccessToken, type PublicOrderDTO } from "@/services/order-service";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{ ingredient?: string; pedido?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const activeIngredient = params.ingredient?.trim() || null;
  const pedidoToken = params.pedido?.trim() || null;

  let initialIngredients: PublicIngredient[] = [];
  let initialProducts: PublicProductDTO[] = [];
  let initialCursor: string | null = null;
  let initialOrder: PublicOrderDTO | null = null;

  try {
    const [ingredients, page, order] = await Promise.all([
      listActiveIngredients(),
      listPublicProducts({ ingredientSlug: activeIngredient, limit: 12 }),
      pedidoToken ? getOrderByAccessToken(pedidoToken) : Promise.resolve(null),
    ]);
    initialIngredients = ingredients;
    initialProducts = page.items;
    initialCursor = page.nextCursor;
    initialOrder = order;
  } catch {
    // Em ambientes sem banco conectado durante build/preview, renderiza estado vazio elegante
  }

  return (
    <StorefrontShell
      initialIngredients={initialIngredients}
      initialProducts={initialProducts}
      initialNextCursor={initialCursor}
      initialActiveIngredient={activeIngredient}
      initialOrder={initialOrder}
    />
  );
}
