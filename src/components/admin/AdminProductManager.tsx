"use client";

import { useEffect, useState } from "react";
import { Edit2, Loader2, Plus, Trash2 } from "lucide-react";
import type { PublicProductDTO } from "@/services/product-service";
import { formatCentsToBrl } from "@/lib/format";

interface ProductFormState {
  name: string;
  description: string;
  shelfLifeDays: string;
  batchNumber: string;
  weightGrams: string;
  packageLengthCm: string;
  packageWidthCm: string;
  packageHeightCm: string;
  priceReais: string;
  stock: string;
  imageUrl: string;
  ingredientsText: string;
  active: boolean;
}

const EMPTY_FORM: ProductFormState = {
  name: "",
  description: "",
  shelfLifeDays: "180",
  batchNumber: "",
  weightGrams: "350",
  packageLengthCm: "12",
  packageWidthCm: "12",
  packageHeightCm: "15",
  priceReais: "28.00",
  stock: "10",
  imageUrl: "/images/logo.png",
  ingredientsText: "",
  active: true,
};

function parseReaisToCents(raw: string): number {
  const normalized = raw.replace(/\./g, "").replace(",", ".").trim();
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

export function AdminProductManager() {
  const [products, setProducts] = useState<PublicProductDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadProducts() {
    try {
      const res = await fetch("/api/admin/products");
      const data = (await res.json()) as { items?: PublicProductDTO[]; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao carregar conservas.");
        return;
      }
      setProducts(data.items ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/products")
      .then((res) => res.json())
      .then((data: { items?: PublicProductDTO[]; error?: string }) => {
        if (cancelled) return;
        if (data.error) {
          setError(data.error);
        } else {
          setProducts(data.items ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Erro ao carregar conservas.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function startEdit(product: PublicProductDTO) {
    setEditingId(product.id);
    setForm({
      name: product.name,
      description: product.description,
      shelfLifeDays: String(product.shelfLifeDays),
      batchNumber: product.batchNumber,
      weightGrams: String(product.weightGrams),
      packageLengthCm: product.packageLengthCm ? String(product.packageLengthCm) : "",
      packageWidthCm: product.packageWidthCm ? String(product.packageWidthCm) : "",
      packageHeightCm: product.packageHeightCm ? String(product.packageHeightCm) : "",
      priceReais: (product.priceCents / 100).toFixed(2),
      stock: String(product.stock),
      imageUrl: product.imageUrl,
      ingredientsText: product.ingredients.map((i) => i.name).join(", "),
      active: product.active,
    });
    setError(null);
    setFeedback(null);
  }

  function resetForm() {
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);

    const priceCents = parseReaisToCents(form.priceReais);
    const ingredients = form.ingredientsText
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    const payload = {
      name: form.name,
      description: form.description,
      shelfLifeDays: Number(form.shelfLifeDays),
      batchNumber: form.batchNumber,
      weightGrams: Number(form.weightGrams),
      packageLengthCm: form.packageLengthCm ? Number(form.packageLengthCm) : null,
      packageWidthCm: form.packageWidthCm ? Number(form.packageWidthCm) : null,
      packageHeightCm: form.packageHeightCm ? Number(form.packageHeightCm) : null,
      priceCents,
      stock: Number(form.stock),
      imageUrl: form.imageUrl,
      ingredients,
      active: form.active,
    };

    try {
      const endpoint = editingId ? `/api/admin/products/${editingId}` : "/api/admin/products";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao salvar conserva.");
        return;
      }

      setFeedback(editingId ? "Conserva atualizada!" : "Conserva cadastrada!");
      resetForm();
      await loadProducts();
    } catch {
      setError("Erro de conexão ao salvar conserva.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(product: PublicProductDTO) {
    if (!confirm(`Remover ou desativar "${product.name}"?`)) return;
    setError(null);
    const res = await fetch(`/api/admin/products/${product.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError("Não foi possível remover a conserva.");
      return;
    }
    setFeedback("Conserva removida/desativada.");
    await loadProducts();
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form onSubmit={handleSubmit} className="conserva-card space-y-3 p-5 lg:col-span-5">
        <div className="flex items-center justify-between border-b border-[#E4D9C5] pb-3">
          <h2 className="conserva-heading text-lg font-bold">
            {editingId ? "Editar Conserva" : "Nova Conserva"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-medium text-[#5B6470] hover:text-[#031C2E]"
            >
              Cancelar edição
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {feedback && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {feedback}
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[#5B6470]">Nome</label>
          <input
            type="text"
            required
            placeholder="Ex: Pimenta Biquinho no Azeite"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            className="conserva-input"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#5B6470]">
            Ingredientes (separados por vírgula — viram filtro lateral)
          </label>
          <input
            type="text"
            required
            placeholder="Pimenta Biquinho, Azeite Extra Virgem, Alho, Ervas"
            value={form.ingredientsText}
            onChange={(e) => setForm((f) => ({ ...f, ingredientsText: e.target.value }))}
            className="conserva-input"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#5B6470]">Descrição</label>
          <textarea
            rows={3}
            required
            placeholder="Descreva o preparo artesanal, textura e sugestões de harmonização..."
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            className="conserva-input"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">
              Validade (dias)
            </label>
            <input
              type="number"
              min="1"
              max="3650"
              required
              value={form.shelfLifeDays}
              onChange={(e) => setForm((f) => ({ ...f, shelfLifeDays: e.target.value }))}
              className="conserva-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">
              Lote (número)
            </label>
            <input
              type="text"
              required
              placeholder="Ex: 001"
              value={form.batchNumber}
              onChange={(e) => setForm((f) => ({ ...f, batchNumber: e.target.value }))}
              className="conserva-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">Preço (R$)</label>
            <input
              type="text"
              required
              value={form.priceReais}
              onChange={(e) => setForm((f) => ({ ...f, priceReais: e.target.value }))}
              className="conserva-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">Estoque</label>
            <input
              type="number"
              min="0"
              required
              value={form.stock}
              onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
              className="conserva-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">Peso (g)</label>
            <input
              type="number"
              min="50"
              required
              value={form.weightGrams}
              onChange={(e) => setForm((f) => ({ ...f, weightGrams: e.target.value }))}
              className="conserva-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">Comp. (cm)</label>
            <input
              type="number"
              min="1"
              max="100"
              placeholder="12"
              value={form.packageLengthCm}
              onChange={(e) => setForm((f) => ({ ...f, packageLengthCm: e.target.value }))}
              className="conserva-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">Larg. (cm)</label>
            <input
              type="number"
              min="1"
              max="100"
              placeholder="12"
              value={form.packageWidthCm}
              onChange={(e) => setForm((f) => ({ ...f, packageWidthCm: e.target.value }))}
              className="conserva-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">Alt. (cm)</label>
            <input
              type="number"
              min="1"
              max="100"
              placeholder="15"
              value={form.packageHeightCm}
              onChange={(e) => setForm((f) => ({ ...f, packageHeightCm: e.target.value }))}
              className="conserva-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#5B6470]">
            URL da Foto (HTTPS ou /images/...)
          </label>
          <input
            type="text"
            required
            value={form.imageUrl}
            onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
            className="conserva-input"
          />
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-[#031C2E]">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
            className="accent-[#9C7225]"
          />
          <span>Produto ativo na vitrine</span>
        </label>

        <button
          type="submit"
          disabled={saving}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#031C2E] px-4 py-2.5 text-sm font-semibold text-[#FFFEFA] hover:bg-[#9C7225] disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          <span>{editingId ? "Salvar Alterações" : "Cadastrar Conserva"}</span>
        </button>
      </form>

      <div className="conserva-card p-5 lg:col-span-7">
        <h2 className="conserva-heading mb-4 border-b border-[#E4D9C5] pb-3 text-lg font-bold">
          Catálogo Cadastrado ({products.length})
        </h2>

        {loading ? (
          <div className="flex min-h-[200px] items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#9C7225]" />
          </div>
        ) : products.length === 0 ? (
          <p className="text-sm text-[#5B6470]">Nenhuma conserva cadastrada ainda.</p>
        ) : (
          <div className="space-y-3">
            {products.map((product) => (
              <div
                key={product.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4D9C5] bg-[#FAF7F2] p-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#031C2E]">{product.name}</span>
                    {!product.active && (
                      <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700">
                        Inativo
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[#5B6470]">
                    Lote {product.batchNumber} • Validade {product.shelfLifeDays}d •{" "}
                    {product.weightGrams}g • Estoque: <strong>{product.stock}</strong>
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#9C7225]">
                    {product.ingredients.map((i) => i.name).join(" · ")}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#031C2E]">
                    {formatCentsToBrl(product.priceCents)}
                  </span>
                  <button
                    type="button"
                    onClick={() => startEdit(product)}
                    className="rounded-lg border border-[#E4D9C5] bg-[#FFFEFA] p-2 text-[#031C2E] hover:border-[#9C7225]"
                    aria-label={`Editar ${product.name}`}
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(product)}
                    className="rounded-lg border border-[#E4D9C5] bg-[#FFFEFA] p-2 text-red-600 hover:border-red-300"
                    aria-label={`Remover ${product.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
