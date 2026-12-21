"use client";

import Link from "next/link";
import { ArrowLeft, CalendarClock, Hash, Leaf, Package } from "lucide-react";
import type { PublicProductDTO } from "@/services/product-service";
import { formatCentsToBrl } from "@/lib/format";

interface ProductDetailViewProps {
  product: PublicProductDTO;
}

export function ProductDetailView({ product }: ProductDetailViewProps) {
  const outOfStock = product.stock <= 0;

  return (
    <div className="min-h-screen bg-[#FAF7F2]">
      <header className="border-b border-[#E4D9C5] bg-[#FFFEFA]">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#031C2E] hover:text-[#9C7225]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Voltar para a vitrine</span>
          </Link>
          <Link href="/" className="flex items-center gap-2">
            <img
              src="/images/logo.png"
              alt="Logo Conservas Artesanais"
              className="h-10 w-10 object-contain"
            />
            <span className="conserva-heading text-sm font-bold text-[#031C2E]">
              Conservas Artesanais
            </span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="conserva-card grid grid-cols-1 gap-6 overflow-hidden p-5 md:grid-cols-2 md:p-8">
          <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-[#FAF7F2]">
            <img
              src={product.imageUrl || "/images/logo.png"}
              alt={product.name}
              className="h-full w-full object-cover"
            />
            <div className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-[#031C2E]/90 px-3 py-1 text-xs font-semibold text-[#D7AE61]">
              <Leaf className="h-3.5 w-3.5" />
              <span>100% Sem Conservantes</span>
            </div>
          </div>

          <div className="flex flex-col">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#9C7225]">
              Produção Artesanal • Matéria-Prima Selecionada
            </p>
            <h1 className="conserva-heading mt-1 text-2xl font-bold sm:text-3xl">
              {product.name}
            </h1>

            <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#5B6470]">
              {product.description}
            </p>

            <dl className="mt-5 grid grid-cols-3 gap-3 rounded-xl border border-[#E4D9C5] bg-[#FAF7F2] p-3 text-xs">
              <div>
                <dt className="flex items-center gap-1 text-[#5B6470]">
                  <CalendarClock className="h-3.5 w-3.5 text-[#9C7225]" />
                  <span>Validade</span>
                </dt>
                <dd className="mt-1 font-bold text-[#031C2E]">
                  {product.shelfLifeDays} {product.shelfLifeDays === 1 ? "dia" : "dias"}
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1 text-[#5B6470]">
                  <Hash className="h-3.5 w-3.5 text-[#9C7225]" />
                  <span>Lote</span>
                </dt>
                <dd className="mt-1 font-bold text-[#031C2E]">{product.batchNumber}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-1 text-[#5B6470]">
                  <Package className="h-3.5 w-3.5 text-[#9C7225]" />
                  <span>Peso</span>
                </dt>
                <dd className="mt-1 font-bold text-[#031C2E]">{product.weightGrams}g</dd>
              </div>
            </dl>

            <div className="mt-5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#5B6470]">
                Ingredientes
              </p>
              <div className="flex flex-wrap gap-1.5">
                {product.ingredients.map((ing) => (
                  <Link
                    key={ing.id}
                    href={`/?ingredient=${encodeURIComponent(ing.slug)}`}
                    className="rounded-full border border-[#E4D9C5] bg-[#FAF7F2] px-3 py-1 text-xs font-medium text-[#031C2E] hover:border-[#9C7225]"
                  >
                    {ing.name}
                  </Link>
                ))}
              </div>
            </div>

            <div className="mt-auto flex items-center justify-between border-t border-[#E4D9C5] pt-5">
              <div>
                <p className="text-2xl font-bold text-[#031C2E]">
                  {formatCentsToBrl(product.priceCents)}
                </p>
                <p className="text-xs text-[#5B6470]">
                  {outOfStock ? "Produto esgotado" : `${product.stock} unidades disponíveis`}
                </p>
              </div>
              <Link
                href="/"
                className="rounded-lg bg-[#031C2E] px-5 py-2.5 text-sm font-semibold text-[#FFFEFA] transition-colors hover:bg-[#9C7225]"
              >
                Comprar na vitrine
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
