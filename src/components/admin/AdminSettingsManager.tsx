"use client";

import { useEffect, useState } from "react";
import { Loader2, Save, SlidersHorizontal } from "lucide-react";
import type { SystemSettingsDTO } from "@/services/settings-service";

export function AdminSettingsManager() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [shippingOriginCep, setShippingOriginCep] = useState("12940972");
  const [shippingOriginAddress, setShippingOriginAddress] = useState(
    "R. João Pires, 39 - Centro, Atibaia - SP, 12940-972"
  );
  const [contactEmail, setContactEmail] = useState("contato@conservasartesanais.com.br");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/settings")
      .then((res) => res.json())
      .then((data: { settings?: SystemSettingsDTO; error?: string }) => {
        if (cancelled) return;
        if (data.settings) {
          setShippingOriginCep(data.settings.shippingOriginCep);
          setShippingOriginAddress(data.settings.shippingOriginAddress);
          setContactEmail(data.settings.contactEmail);
        } else if (data.error) {
          setError(data.error);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Erro ao carregar configurações do sistema.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shippingOriginCep,
          shippingOriginAddress,
          contactEmail,
        }),
      });
      const data = (await res.json()) as { settings?: SystemSettingsDTO; error?: string };
      if (!res.ok || !data.settings) {
        setError(data.error ?? "Não foi possível salvar as configurações.");
        return;
      }

      setShippingOriginCep(data.settings.shippingOriginCep);
      setShippingOriginAddress(data.settings.shippingOriginAddress);
      setContactEmail(data.settings.contactEmail);
      setSuccess("Configurações salvas! As alterações já estão em vigor.");
    } catch {
      setError("Erro de conexão ao salvar configurações.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[240px] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#9C7225]" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="conserva-card p-5">
        <div className="mb-4 flex items-center gap-2 border-b border-[#E4D9C5] pb-3">
          <SlidersHorizontal className="h-5 w-5 text-[#9C7225]" />
          <div>
            <h2 className="conserva-heading text-lg font-bold">
              Configurações de Frete &amp; Contato
            </h2>
            <p className="text-xs text-[#5B6470]">
              Defina o endereço de postagem usado no cálculo do Melhor Envio e o e-mail de contato da loja.
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {success && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {success}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">
              CEP de origem (8 dígitos)
            </label>
            <input
              type="text"
              required
              value={shippingOriginCep}
              onChange={(e) => setShippingOriginCep(e.target.value)}
              placeholder="12940972"
              className="conserva-input"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">
              E-mail de contato e notificações
            </label>
            <input
              type="email"
              required
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="contato@conservasartesanais.com.br"
              className="conserva-input"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#5B6470]">
              Endereço completo de postagem
            </label>
            <input
              type="text"
              required
              value={shippingOriginAddress}
              onChange={(e) => setShippingOriginAddress(e.target.value)}
              className="conserva-input"
            />
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#031C2E] px-4 py-2 text-sm font-semibold text-[#FFFEFA] hover:bg-[#9C7225] disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>Salvar Configurações</span>
          </button>
        </div>
      </div>
    </form>
  );
}
