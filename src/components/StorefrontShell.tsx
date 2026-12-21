"use client";

import { useCallback, useState } from "react";
import { Menu, ShoppingCart, X } from "lucide-react";
import type { PublicIngredient, PublicProductDTO } from "@/services/product-service";
import type { PublicOrderDTO } from "@/services/order-service";
import { IngredientSidebar } from "@/components/IngredientSidebar";
import { ProductCatalogFeed } from "@/components/ProductCatalogFeed";
import { CheckoutSidebar, type CartItem } from "@/components/CheckoutSidebar";

interface StorefrontShellProps {
  initialIngredients: PublicIngredient[];
  initialProducts: PublicProductDTO[];
  initialNextCursor: string | null;
  initialActiveIngredient: string | null;
  initialOrder: PublicOrderDTO | null;
}

export function StorefrontShell({
  initialIngredients,
  initialProducts,
  initialNextCursor,
  initialActiveIngredient,
  initialOrder,
}: StorefrontShellProps) {
  const [ingredients, setIngredients] = useState<PublicIngredient[]>(initialIngredients);
  const [products, setProducts] = useState<PublicProductDTO[]>(initialProducts);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [activeIngredientSlug, setActiveIngredientSlug] = useState<string | null>(
    initialActiveIngredient
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isSwitchingFilter, setIsSwitchingFilter] = useState(false);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [activeOrder, setActiveOrder] = useState<PublicOrderDTO | null>(initialOrder);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileCheckoutOpen, setMobileCheckoutOpen] = useState(Boolean(initialOrder));

  const activeIngredientName =
    ingredients.find((ing) => ing.slug === activeIngredientSlug)?.name ?? null;

  const handleSelectIngredient = useCallback(async (slug: string | null) => {
    setActiveIngredientSlug(slug);
    setMobileMenuOpen(false);
    setIsSwitchingFilter(true);

    try {
      const params = new URLSearchParams({ limit: "12", includeIngredients: "true" });
      if (slug) params.set("ingredient", slug);
      const res = await fetch(`/api/products?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: PublicProductDTO[];
        nextCursor: string | null;
        ingredients?: PublicIngredient[];
      };
      setProducts(data.items);
      setNextCursor(data.nextCursor);
      if (data.ingredients) setIngredients(data.ingredients);
    } finally {
      setIsSwitchingFilter(false);
    }
  }, []);

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);

    try {
      const params = new URLSearchParams({ limit: "12", cursor: nextCursor });
      if (activeIngredientSlug) params.set("ingredient", activeIngredientSlug);
      const res = await fetch(`/api/products?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: PublicProductDTO[];
        nextCursor: string | null;
      };
      setProducts((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const fresh = data.items.filter((p) => !existingIds.has(p.id));
        return [...prev, ...fresh];
      });
      setNextCursor(data.nextCursor);
    } finally {
      setIsLoadingMore(false);
    }
  }, [activeIngredientSlug, isLoadingMore, nextCursor]);

  const handleAddToCart = useCallback((product: PublicProductDTO, quantity: number) => {
    setActiveOrder(null);
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        const nextQty = Math.min(product.stock, existing.quantity + quantity);
        return prev.map((item) =>
          item.product.id === product.id ? { ...item, quantity: nextQty } : item
        );
      }
      return [...prev, { product, quantity: Math.min(product.stock, quantity) }];
    });
  }, []);

  const handleUpdateQuantity = useCallback((productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const nextQty = Math.min(item.product.stock, item.quantity + delta);
          return { ...item, quantity: nextQty };
        })
        .filter((item) => item.quantity > 0)
    );
  }, []);

  const handleRemoveItem = useCallback((productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const handleOrderCreated = useCallback((order: PublicOrderDTO) => {
    setActiveOrder(order);
    setCart([]);
  }, []);

  const handleResetOrder = useCallback(() => {
    setActiveOrder(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("pedido");
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  const totalCartItems = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#031C2E]">
      {/* Barra superior mobile */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-[#E4D9C5] bg-[#FFFEFA] px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Abrir menu de ingredientes"
          className="rounded-lg border border-[#E4D9C5] p-2 text-[#031C2E]"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2">
          <img
            src="/images/logo.png"
            alt="Logo Conservas Artesanais"
            className="h-8 w-8 object-contain"
          />
          <span className="conserva-heading text-base font-bold">Conservas Artesanais</span>
        </div>

        <button
          type="button"
          onClick={() => setMobileCheckoutOpen(true)}
          aria-label="Abrir carrinho"
          className="relative rounded-lg border border-[#E4D9C5] p-2 text-[#031C2E]"
        >
          <ShoppingCart className="h-5 w-5" />
          {totalCartItems > 0 && (
            <span className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#9C7225] text-[10px] font-bold text-[#FFFEFA]">
              {totalCartItems}
            </span>
          )}
        </button>
      </div>

      {/* Layout 3 colunas desktop */}
      <div className="mx-auto flex min-h-screen max-w-[1600px]">
        <div className="hidden w-64 shrink-0 lg:block">
          <div className="sticky top-0 h-screen">
            <IngredientSidebar
              ingredients={ingredients}
              activeIngredientSlug={activeIngredientSlug}
              onSelectIngredient={handleSelectIngredient}
            />
          </div>
        </div>

        <main className="min-w-0 flex-1">
          <ProductCatalogFeed
            products={products}
            activeIngredientName={activeIngredientName}
            hasMore={Boolean(nextCursor)}
            isLoadingMore={isLoadingMore}
            isSwitchingFilter={isSwitchingFilter}
            onLoadMore={handleLoadMore}
            onAddToCart={handleAddToCart}
            onSelectIngredient={handleSelectIngredient}
          />
        </main>

        <div className="hidden w-88 shrink-0 lg:block xl:w-96">
          <div className="sticky top-0 h-screen">
            <CheckoutSidebar
              cart={cart}
              activeOrder={activeOrder}
              onUpdateQuantity={handleUpdateQuantity}
              onRemoveItem={handleRemoveItem}
              onOrderCreated={handleOrderCreated}
              onResetOrder={handleResetOrder}
            />
          </div>
        </div>
      </div>

      {/* Gaveta mobile: Ingredientes */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#031C2E]/45"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 h-full w-72 max-w-[85vw] bg-[#FFFEFA]">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Fechar menu"
              className="absolute top-3 right-3 rounded-lg p-1.5 text-[#5B6470]"
            >
              <X className="h-5 w-5" />
            </button>
            <IngredientSidebar
              ingredients={ingredients}
              activeIngredientSlug={activeIngredientSlug}
              onSelectIngredient={handleSelectIngredient}
            />
          </div>
        </div>
      )}

      {/* Gaveta mobile: Checkout */}
      {mobileCheckoutOpen && (
        <div className="fixed inset-0 z-50 flex justify-end lg:hidden">
          <div
            className="fixed inset-0 bg-[#031C2E]/45"
            onClick={() => setMobileCheckoutOpen(false)}
          />
          <div className="relative z-10 h-full w-full max-w-md bg-[#FFFEFA]">
            <button
              type="button"
              onClick={() => setMobileCheckoutOpen(false)}
              aria-label="Fechar carrinho"
              className="absolute top-3 right-3 z-20 rounded-lg p-1.5 text-[#5B6470]"
            >
              <X className="h-5 w-5" />
            </button>
            <CheckoutSidebar
              cart={cart}
              activeOrder={activeOrder}
              onUpdateQuantity={handleUpdateQuantity}
              onRemoveItem={handleRemoveItem}
              onOrderCreated={handleOrderCreated}
              onResetOrder={handleResetOrder}
            />
          </div>
        </div>
      )}
    </div>
  );
}
