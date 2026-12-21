"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock, Hash, Leaf, Minus, Plus, ShoppingBag } from "lucide-react";
import type { PublicProductDTO } from "@/services/product-service";
import { formatCentsToBrl } from "@/lib/format";

interface ProductCardProps {
  product: PublicProductDTO;
  onAddToCart: (product: PublicProductDTO, quantity: number) => void;
  onSelectIngredient: (slug: string) => void;
}

export function ProductCard({
  product,
  onAddToCart,
  onSelectIngredient,
}: ProductCardProps) {
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);

  const outOfStock = product.stock <= 0;
  const maxQty = Math.max(1, Math.min(product.stock, 50));

  function handleConfirmBuy() {
    if (outOfStock) return;
    onAddToCart(product, quantity);
    setJustAdded(true);
    setQuantity(1);
    setTimeout(() => setJustAdded(false), 1400);
  }

  return (
    <article className="conserva-card flex flex-col overflow-hidden">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#FAF7F2]">
        <img
          src={product.imageUrl || "/images/logo.png"}
          alt={product.name}
          loading="lazy"
          onError={(e) => {
            e.currentTarget.src = "/images/logo.png";
          }}
          className="h-full w-full object-cover"
        />
        <div className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-[#031C2E]/90 px-2.5 py-1 text-[11px] font-semibold text-[#D7AE61] backdrop-blur-sm">
          <Leaf className="h-3 w-3" />
          <span>Sem Conservantes</span>
        </div>
        {outOfStock && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#031C2E]/60">
            <span className="rounded-full bg-[#FFFEFA] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#031C2E]">
              Esgotado
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <Link href={`/conserva/${product.slug}`} className="hover:underline">
            <h3 className="conserva-heading text-lg font-bold leading-snug text-[#031C2E]">
              {product.name}
            </h3>
          </Link>
          <span className="shrink-0 rounded-md bg-[#FAF7F2] px-2 py-0.5 text-xs font-medium text-[#9C7225]">
            {product.weightGrams}g
          </span>
        </div>

        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#5B6470]">
          {product.description}
        </p>

        <dl className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-[#E4D9C5]/70 bg-[#FAF7F2]/70 px-2.5 py-2 text-xs text-[#5B6470]">
          <div className="flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5 text-[#9C7225]" />
            <div>
              <dt className="text-[10px] uppercase tracking-wide">Validade</dt>
              <dd className="font-semibold text-[#031C2E]">
                {product.shelfLifeDays} {product.shelfLifeDays === 1 ? "dia" : "dias"}
              </dd>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Hash className="h-3.5 w-3.5 text-[#9C7225]" />
            <div>
              <dt className="text-[10px] uppercase tracking-wide">Lote</dt>
              <dd className="font-semibold text-[#031C2E]">{product.batchNumber}</dd>
            </div>
          </div>
        </dl>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {product.ingredients.map((ing) => (
            <button
              key={ing.id}
              type="button"
              onClick={() => onSelectIngredient(ing.slug)}
              className="rounded-full border border-[#E4D9C5] bg-[#FAF7F2] px-2.5 py-0.5 text-[11px] font-medium text-[#031C2E] transition-colors hover:border-[#9C7225] hover:bg-[#9C7225]/10"
            >
              {ing.name}
            </button>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between text-xs">
          <Link
            href={`/conserva/${product.slug}`}
            className="font-semibold text-[#9C7225] underline-offset-2 hover:underline"
          >
            Ver detalhes →
          </Link>
        </div>

        <div className="mt-auto pt-4">
          <div className="flex items-baseline justify-between border-t border-[#FAF7F2] pt-3">
            <span className="text-xl font-bold text-[#031C2E]">
              {formatCentsToBrl(product.priceCents)}
            </span>
            <span className="text-xs text-[#5B6470]">
              {outOfStock ? "Indisponível" : `${product.stock} em estoque`}
            </span>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-[#E4D9C5] bg-[#FAF7F2]">
              <button
                type="button"
                aria-label={`Diminuir quantidade de ${product.name}`}
                disabled={outOfStock || quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="p-2 text-[#031C2E] disabled:opacity-40"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-7 text-center text-sm font-semibold text-[#031C2E]">
                {quantity}
              </span>
              <button
                type="button"
                aria-label={`Aumentar quantidade de ${product.name}`}
                disabled={outOfStock || quantity >= maxQty}
                onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                className="p-2 text-[#031C2E] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              disabled={outOfStock}
              onClick={handleConfirmBuy}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#031C2E] px-3 py-2 text-sm font-semibold text-[#FFFEFA] transition-colors hover:bg-[#9C7225] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>{justAdded ? "Adicionado!" : "Comprar"}</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
