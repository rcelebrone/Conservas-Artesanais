import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { StorefrontShell } from "@/components/StorefrontShell";
import { ProductDetailView } from "@/components/ProductDetailView";
import type { PublicIngredient, PublicProductDTO } from "@/services/product-service";

const INGREDIENTS: PublicIngredient[] = [
  { id: "ing_1", name: "Pimenta Biquinho", slug: "pimenta-biquinho", count: 1 },
  { id: "ing_2", name: "Alho", slug: "alho", count: 1 },
];

const PRODUCTS: PublicProductDTO[] = [
  {
    id: "prod_1",
    name: "Pimenta Biquinho Artesanal",
    slug: "pimenta-biquinho-artesanal",
    description: "Conserva caseira sem conservantes com azeite extra virgem.",
    shelfLifeDays: 180,
    batchNumber: "007",
    weightGrams: 350,
    packageLengthCm: 12,
    packageWidthCm: 12,
    packageHeightCm: 15,
    priceCents: 3400,
    stock: 10,
    imageUrl: "/images/logo.png",
    active: true,
    ingredients: [{ id: "ing_1", name: "Pimenta Biquinho", slug: "pimenta-biquinho" }],
    createdAt: "2026-12-01T10:00:00.000Z",
  },
];

describe("Vitrine Pública — Conservas Artesanais", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renderiza catálogo com validade, lote, selo sem conservantes e sem gamificação/ranking", () => {
    render(
      <StorefrontShell
        initialIngredients={INGREDIENTS}
        initialProducts={PRODUCTS}
        initialNextCursor={null}
        initialActiveIngredient={null}
        initialOrder={null}
      />
    );

    expect(screen.getByText("Nossas Conservas Artesanais")).toBeTruthy();
    expect(screen.getByText("Pimenta Biquinho Artesanal")).toBeTruthy();
    expect(screen.getByText("180 dias")).toBeTruthy();
    expect(screen.getByText("007")).toBeTruthy();
    expect(screen.getAllByText("Sem conservantes").length).toBeGreaterThan(0);

    // Garante ausência total de elementos sociais/gamificação
    expect(screen.queryByText("Ranking")).toBeNull();
    expect(screen.queryByText("Entrar com Google")).toBeNull();
  });

  it("filtra por ingrediente na barra lateral e adiciona conserva ao carrinho", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: PRODUCTS,
          nextCursor: null,
          ingredients: INGREDIENTS,
        }),
        { status: 200 }
      )
    );

    render(
      <StorefrontShell
        initialIngredients={INGREDIENTS}
        initialProducts={PRODUCTS}
        initialNextCursor={null}
        initialActiveIngredient={null}
        initialOrder={null}
      />
    );

    fireEvent.click(screen.getByText("Alho"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/products?limit=12&includeIngredients=true&ingredient=alho")
      );
    });

    fireEvent.click(screen.getByText("Comprar"));
    expect(screen.getByText("Enviar Pedido para Cálculo de Frete")).toBeTruthy();
  });

  it("renderiza página de detalhe da conserva com lote, validade e ingredientes", () => {
    render(<ProductDetailView product={PRODUCTS[0]} />);

    expect(screen.getByText("Pimenta Biquinho Artesanal")).toBeTruthy();
    expect(screen.getByText("180 dias")).toBeTruthy();
    expect(screen.getByText("007")).toBeTruthy();
    expect(screen.getByText("350g")).toBeTruthy();
    expect(screen.getByText("Pimenta Biquinho")).toBeTruthy();
  });
});
