"use client";

import Link from "next/link";
import { Leaf } from "lucide-react";
import type { PublicIngredient } from "@/services/product-service";

interface IngredientSidebarProps {
  ingredients: PublicIngredient[];
  activeIngredientSlug: string | null;
  onSelectIngredient: (slug: string | null) => void;
}

export function IngredientSidebar({
  ingredients,
  activeIngredientSlug,
  onSelectIngredient,
}: IngredientSidebarProps) {
  return (
    <div className="flex h-full flex-col border-r border-[#E4D9C5] bg-[#FFFEFA]">
      <div className="flex flex-col items-center border-b border-[#E4D9C5] px-5 py-6 text-center">
        <Link href="/" className="flex flex-col items-center">
          <img
            src="/images/logo.png"
            alt="Logo Conservas Artesanais"
            className="h-28 w-28 object-contain"
          />
          <p className="mt-2 text-xs font-semibold tracking-widest uppercase text-[#9C7225]">
            Conservas Artesanais
          </p>
        </Link>

        <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#5A6E4E]/30 bg-[#5A6E4E]/10 px-3 py-1 text-[11px] font-medium text-[#5A6E4E]">
          <Leaf className="h-3.5 w-3.5" />
          <span>Sem conservantes</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <p className="mb-3 px-2 text-xs font-semibold tracking-wider uppercase text-[#5B6470]">
          Filtrar por Ingrediente
        </p>

        <nav className="space-y-1">
          <button
            type="button"
            onClick={() => onSelectIngredient(null)}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors ${
              activeIngredientSlug === null
                ? "bg-[#031C2E] font-medium text-[#FFFEFA]"
                : "text-[#031C2E] hover:bg-[#FAF7F2]"
            }`}
          >
            <span>Todas as conservas</span>
          </button>

          {ingredients.map((ingredient) => {
            const selected = activeIngredientSlug === ingredient.slug;
            return (
              <button
                key={ingredient.id}
                type="button"
                onClick={() => onSelectIngredient(ingredient.slug)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  selected
                    ? "bg-[#031C2E] font-medium text-[#FFFEFA]"
                    : "text-[#031C2E] hover:bg-[#FAF7F2]"
                }`}
              >
                <span className="truncate">{ingredient.name}</span>
                {typeof ingredient.count === "number" && (
                  <span
                    className={`ml-2 text-xs ${
                      selected ? "text-[#D7AE61]" : "text-[#5B6470]"
                    }`}
                  >
                    {ingredient.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[#E4D9C5] p-4 text-center text-[11px] leading-relaxed text-[#5B6470]">
        Matéria-prima selecionada, preparo artesanal e pagamento direto no Pix.
      </div>
    </div>
  );
}
