"use client";

import { Leaf, Loader2 } from "lucide-react";
import type { PublicProductDTO } from "@/services/product-service";
import { ProductCard } from "@/components/ProductCard";

interface ProductCatalogFeedProps {
  products: PublicProductDTO[];
  activeIngredientName: string | null;
  hasMore: boolean;
  isLoadingMore: boolean;
  isSwitchingFilter: boolean;
  onLoadMore: () => void;
  onAddToCart: (product: PublicProductDTO, quantity: number) => void;
  onSelectIngredient: (slug: string | null) => void;
}

export function ProductCatalogFeed({
  products,
  activeIngredientName,
  hasMore,
  isLoadingMore,
  isSwitchingFilter,
  onLoadMore,
  onAddToCart,
  onSelectIngredient,
}: ProductCatalogFeedProps) {
  return (
    <section className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#E4D9C5] pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#9C7225]">
            Produção Artesanal • Toque Caseiro • Sem Conservantes
          </p>
          <h1 className="conserva-heading mt-1 text-2xl font-bold sm:text-3xl">
            {activeIngredientName
              ? `Conservas com ${activeIngredientName}`
              : "Nossas Conservas Artesanais"}
          </h1>
        </div>

        {activeIngredientName && (
          <button
            type="button"
            onClick={() => onSelectIngredient(null)}
            className="rounded-full border border-[#E4D9C5] bg-[#FFFEFA] px-3 py-1 text-xs font-medium text-[#031C2E] hover:border-[#9C7225]"
          >
            Limpar filtro
          </button>
        )}
      </header>

      {isSwitchingFilter ? (
        <div className="flex min-h-[260px] items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#9C7225]" />
        </div>
      ) : products.length === 0 ? (
        <div className="conserva-card flex min-h-[260px] flex-col items-center justify-center p-8 text-center">
          <Leaf className="h-10 w-10 text-[#9C7225]" />
          <h2 className="conserva-heading mt-3 text-lg font-bold">
            Nenhuma conserva encontrada
          </h2>
          <p className="mt-1 max-w-md text-sm text-[#5B6470]">
            Em breve novos potes artesanais estarão disponíveis aqui.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-2 2xl:grid-cols-3">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                onAddToCart={onAddToCart}
                onSelectIngredient={(slug) => onSelectIngredient(slug)}
              />
            ))}
          </div>

          {hasMore && (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={onLoadMore}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E4D9C5] bg-[#FFFEFA] px-5 py-2.5 text-sm font-semibold text-[#031C2E] transition-colors hover:border-[#9C7225] hover:bg-[#FAF7F2] disabled:opacity-60"
              >
                {isLoadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{isLoadingMore ? "Carregando..." : "Carregar mais conservas"}</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
