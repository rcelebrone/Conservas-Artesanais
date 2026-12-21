"use client";

import { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import type { ShippingRateDTO } from "@/services/shipping-service";

export function AdminShippingManager() {
  const [rates, setRates] = useState<ShippingRateDTO[]>([]);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/shipping-rates")
      .then((res) => res.json())
      .then((data: { rates?: ShippingRateDTO[] }) => {
        const list = data.rates ?? [];
        setRates(list);
        const drafts: Record<string, string> = {};
        for (const r of list) {
          drafts[r.uf] = (r.priceCents / 100).toFixed(2);
        }
        setPriceDrafts(drafts);
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleSaveAll() {
    setSaving(true);
    setError(null);
    setMessage(null);

    try {
      const payload: Array<{ uf: string; priceCents: number; active: boolean }> = [];
      for (const rate of rates) {
        const raw = (priceDrafts[rate.uf] ?? "0").trim().replace(",", ".");
        if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
          setError(`Valor de frete inválido para ${rate.label}: "${priceDrafts[rate.uf] ?? ""}".`);
          return;
        }
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed < 0) {
          setError(`Valor de frete inválido para ${rate.label}.`);
          return;
        }
        payload.push({
          uf: rate.uf,
          priceCents: Math.round(parsed * 100),
          active: rate.active,
        });
      }

      const res = await fetch("/api/admin/shipping-rates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rates: payload }),
      });

      const data = (await res.json()) as { rates?: ShippingRateDTO[]; error?: string };
      if (!res.ok || !data.rates) {
        setError(data.error ?? "Erro ao salvar tabela de frete.");
        return;
      }

      setRates(data.rates);
      setMessage("Tabela de frete por UF atualizada com sucesso!");
    } catch {
      setError("Erro de conexão ao salvar tabela de frete.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12 text-[#8B7A6C]">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="conserva-card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="conserva-heading text-lg font-bold">Tabela de Frete Fixo por UF</h2>
          <p className="text-xs text-[#8B7A6C]">
            Estados ativos geram Pix imediatamente no checkout. Estados desativados entram como{" "}
            <strong>Pendente de Frete</strong> para cotação manual sem risco.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAll}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#3C2E26] px-4 py-2 text-xs font-semibold text-[#FFFDF8] hover:bg-[#3C2E26]/90 disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Salvar Tabela
        </button>
      </div>

      {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {message && (
        <p className="mb-3 rounded-lg bg-[#CBD3C1]/40 px-3 py-2 text-xs font-medium text-[#3C2E26]">
          {message}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {rates.map((rate) => (
          <div
            key={rate.uf}
            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 ${
              rate.active
                ? "border-[#92A38D] bg-[#FAF5EE]"
                : "border-[#CBD3C1] bg-[#FFFDF8] opacity-75"
            }`}
          >
            <label className="flex items-center gap-2 text-xs font-semibold text-[#3C2E26]">
              <input
                type="checkbox"
                checked={rate.active}
                onChange={(e) =>
                  setRates((prev) =>
                    prev.map((r) =>
                      r.uf === rate.uf ? { ...r, active: e.target.checked } : r
                    )
                  )
                }
              />
              <span>{rate.label}</span>
            </label>

            <div className="flex items-center gap-1">
              <span className="text-xs text-[#8B7A6C]">R$</span>
              <input
                type="text"
                value={priceDrafts[rate.uf] ?? "0.00"}
                onChange={(e) =>
                  setPriceDrafts((prev) => ({ ...prev, [rate.uf]: e.target.value }))
                }
                aria-label={`Valor do frete para ${rate.uf}`}
                className="conserva-input !w-20 !py-1 text-right text-xs"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
