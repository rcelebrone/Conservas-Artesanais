"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HandCoins,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Truck,
  XCircle,
} from "lucide-react";
import type { PublicOrderDTO } from "@/services/order-service";
import {
  buildWhatsappOrderLink,
  formatCentsToBrl,
  normalizeWhatsappDigits,
} from "@/lib/format";

interface AdminCoffeeOption {
  id: string;
  name: string;
  priceCents: number;
  active: boolean;
}

interface InPersonDraftItem {
  productId: string;
  quantity: number;
}

const STATUS_LABEL: Record<string, string> = {
  AWAITING_SHIPPING: "Pendente de Frete",
  READY_FOR_PAYMENT: "Frete Definido (Aguardando Pix)",
  PENDING_PAYMENT: "Pix Gerado (Aguardando Pagamento)",
  PAID: "Pago via Pix",
  CANCELLED: "Cancelado",
  EXPIRED: "Pix Expirado",
};

export function AdminOrdersManager() {
  const [orders, setOrders] = useState<PublicOrderDTO[]>([]);
  const [coffees, setCoffees] = useState<AdminCoffeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [shippingInputs, setShippingInputs] = useState<Record<string, string>>({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [completingOrderId, setCompletingOrderId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Estado do formulário de venda presencial manual
  const [showInPersonForm, setShowInPersonForm] = useState(false);
  const [inPersonEmail, setInPersonEmail] = useState("");
  const [inPersonName, setInPersonName] = useState("");
  const [inPersonItems, setInPersonItems] = useState<InPersonDraftItem[]>([
    { productId: "", quantity: 1 },
  ]);
  const [submittingInPerson, setSubmittingInPerson] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/orders");
      if (!res.ok) return;
      const data = (await res.json()) as { orders: PublicOrderDTO[] };
      setOrders(data.orders);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/orders")
      .then((res) => (res.ok ? res.json().catch(() => null) : null))
      .then((data: { orders?: PublicOrderDTO[] } | null) => {
        if (active && data?.orders) {
          setOrders(data.orders);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadCoffees = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/products");
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        coffees?: AdminCoffeeOption[];
      } | null;
      if (data?.coffees) {
        setCoffees(data.coffees);
        const firstId = data.coffees[0]?.id ?? "";
        if (firstId) {
          setInPersonItems((prev) =>
            prev.length === 1 && !prev[0]?.productId
              ? [{ productId: firstId, quantity: 1 }]
              : prev
          );
        }
      }
    } catch {
      // ignora erro silenciosamente; UI exibe aviso de catálogo indisponível
    }
  }, []);

  function getCheckoutLink(accessToken: string): string {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://cafezen.rcelebrone.com";
    return `${origin}/?pedido=${encodeURIComponent(accessToken)}`;
  }

  function resetInPersonForm() {
    setInPersonEmail("");
    setInPersonName("");
    setInPersonItems([{ productId: coffees[0]?.id ?? "", quantity: 1 }]);
  }

  function handleAddInPersonItem() {
    setInPersonItems((prev) => [
      ...prev,
      { productId: coffees[0]?.id ?? "", quantity: 1 },
    ]);
  }

  function handleRemoveInPersonItem(index: number) {
    setInPersonItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }

  function handleUpdateInPersonItem(
    index: number,
    patch: Partial<InPersonDraftItem>
  ) {
    setInPersonItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item))
    );
  }

  async function handleSubmitInPersonSale(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const validItems = inPersonItems.filter((item) => item.productId.trim().length > 0);
    if (validItems.length === 0) {
      setError("Selecione ao menos um conserva para registrar a venda presencial.");
      return;
    }

    setSubmittingInPerson(true);
    try {
      const res = await fetch("/api/admin/orders/in-person", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerEmail: inPersonEmail.trim(),
          customerName: inPersonName.trim() || null,
          items: validItems.map((item) => ({
            productId: item.productId,
            quantity: Number(item.quantity),
          })),
        }),
      });
      const data = (await res.json()) as {
        order?: PublicOrderDTO;
        emailSent?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao registrar venda presencial.");
        return;
      }

      setSuccessMessage(
        data.emailSent
          ? "Venda presencial registrada com sucesso! E-mail enviado ao cliente."
          : "Venda presencial registrada com sucesso! Aviso: não foi possível enviar o e-mail de confirmação ao cliente."
      );
      resetInPersonForm();
      setShowInPersonForm(false);
      await loadOrders();
    } catch {
      setError("Erro de conexão ao registrar venda presencial.");
    } finally {
      setSubmittingInPerson(false);
    }
  }

  async function handleCompleteInPerson(orderId: string) {
    const confirmed = window.confirm(
      "Concluir este pedido como pago presencialmente? O frete será zerado, o estoque não será alterado, um e-mail será enviado ao cliente e o pedido não poderá ser cancelado depois."
    );
    if (!confirmed) return;

    setCompletingOrderId(orderId);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/complete-in-person`, {
        method: "PATCH",
      });
      const data = (await res.json()) as {
        order?: PublicOrderDTO;
        emailSent?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Erro ao concluir pedido presencialmente.");
        return;
      }
      setSuccessMessage(
        data.emailSent
          ? "Pedido concluído presencialmente! E-mail enviado ao cliente."
          : "Pedido concluído presencialmente! Aviso: não foi possível enviar o e-mail de confirmação ao cliente."
      );
      await loadOrders();
    } catch {
      setError("Erro de conexão ao concluir pedido presencialmente.");
    } finally {
      setCompletingOrderId(null);
    }
  }

  async function handleSaveShipping(orderId: string) {
    const raw = shippingInputs[orderId] ?? "";
    const parsed = Number(raw.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError("Informe um valor de frete válido (ex.: 22.50).");
      return;
    }

    setSavingOrderId(orderId);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/shipping`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shippingCents: Math.round(parsed * 100) }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Erro ao salvar frete.");
        return;
      }
      await loadOrders();
    } finally {
      setSavingOrderId(null);
    }
  }

  async function handleCancelOrder(orderId: string) {
    if (!window.confirm("Cancelar este pedido?")) return;
    const res = await fetch(`/api/admin/orders/${orderId}/cancel`, {
      method: "PATCH",
    });
    if (res.ok) {
      await loadOrders();
    }
  }

  async function handleCopyLink(orderId: string, token: string) {
    try {
      await navigator.clipboard.writeText(getCheckoutLink(token));
      setCopiedOrderId(orderId);
      setTimeout(() => setCopiedOrderId(null), 1800);
    } catch {
      // ignora
    }
  }

  const pendingShippingCount = orders.filter((o) => o.status === "AWAITING_SHIPPING").length;
  const coffeePriceMap = new Map(coffees.map((c) => [c.id, c.priceCents]));
  const estimatedSubtotalCents = inPersonItems.reduce((acc, item) => {
    const unitPrice = coffeePriceMap.get(item.productId) ?? 0;
    const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 0;
    return acc + unitPrice * qty;
  }, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="conserva-heading text-xl font-bold">Pedidos Recebidos</h2>
          <p className="text-xs text-[#8B7A6C]">
            {pendingShippingCount > 0
              ? `${pendingShippingCount} pedido(s) aguardando definição de frete no topo.`
              : "Nenhum pedido aguardando cálculo de frete no momento."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setSuccessMessage(null);
              const nextOpen = !showInPersonForm;
              setShowInPersonForm(nextOpen);
              if (nextOpen && coffees.length === 0) {
                void loadCoffees();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3C2E26] px-3 py-1.5 text-xs font-semibold text-[#FFFDF8] hover:bg-[#3C2E26]/90"
          >
            <HandCoins className="h-3.5 w-3.5" />
            {showInPersonForm ? "Fechar Venda Presencial" : "Registrar Venda Presencial"}
          </button>

          <button
            type="button"
            onClick={loadOrders}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD3C1] bg-[#FFFDF8] px-3 py-1.5 text-xs font-semibold text-[#3C2E26] hover:bg-[#CBD3C1]/40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}

      {successMessage && (
        <p
          role="status"
          className="inline-flex w-full items-center gap-2 rounded-lg border border-[#92A38D] bg-[#92A38D]/15 px-3 py-2 text-xs font-medium text-[#3C2E26]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#92A38D]" />
          {successMessage}
        </p>
      )}

      {showInPersonForm && (
        <form
          onSubmit={handleSubmitInPersonSale}
          className="conserva-card space-y-4 border-2 border-[#92A38D] p-5"
        >
          <div>
            <h3 className="conserva-heading text-base font-bold text-[#3C2E26]">
              Registrar Venda Presencial
            </h3>
            <p className="mt-0.5 text-xs text-[#8B7A6C]">
              Gera um pedido concluído vinculado ao e-mail do cliente para liberar avaliações e
              gamificação. Não altera o estoque e envia confirmação por e-mail ao cliente.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="in-person-email"
                className="mb-1 block text-xs font-semibold text-[#3C2E26]"
              >
                E-mail do cliente *
              </label>
              <input
                id="in-person-email"
                type="email"
                required
                placeholder="cliente@exemplo.com"
                value={inPersonEmail}
                onChange={(e) => setInPersonEmail(e.target.value)}
                className="conserva-input"
              />
            </div>

            <div>
              <label
                htmlFor="in-person-name"
                className="mb-1 block text-xs font-semibold text-[#3C2E26]"
              >
                Nome do cliente (opcional)
              </label>
              <input
                id="in-person-name"
                type="text"
                placeholder="Ex.: Maria Silva"
                value={inPersonName}
                onChange={(e) => setInPersonName(e.target.value)}
                className="conserva-input"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#3C2E26]">Cafés comprados *</span>
              <button
                type="button"
                onClick={handleAddInPersonItem}
                disabled={coffees.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-[#CBD3C1] bg-[#FAF5EE] px-2.5 py-1 text-xs font-semibold text-[#3C2E26] hover:bg-[#CBD3C1]/40 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar conserva
              </button>
            </div>

            {coffees.length === 0 ? (
              <p className="text-xs text-[#8B7A6C]">
                Nenhum conserva cadastrado para seleção. Cadastre conservas na aba &quot;Cafés &amp; Notas
                Sensoriais&quot;.
              </p>
            ) : (
              <div className="space-y-2">
                {inPersonItems.map((item, idx) => (
                  <div key={idx} className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Conserva ${idx + 1}`}
                      value={item.productId}
                      onChange={(e) =>
                        handleUpdateInPersonItem(idx, { productId: e.target.value })
                      }
                      required
                      className="conserva-input min-w-[220px] flex-1"
                    >
                      <option value="">Selecione um conserva...</option>
                      {coffees.map((coffee) => (
                        <option key={coffee.id} value={coffee.id}>
                          {coffee.name} — {formatCentsToBrl(coffee.priceCents)}
                          {coffee.active ? "" : " (Inativo)"}
                        </option>
                      ))}
                    </select>

                    <input
                      aria-label={`Quantidade ${idx + 1}`}
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={item.quantity}
                      onChange={(e) =>
                        handleUpdateInPersonItem(idx, {
                          quantity: Math.max(1, Math.min(50, Number(e.target.value) || 1)),
                        })
                      }
                      className="conserva-input !w-20 text-center"
                    />

                    {inPersonItems.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remover item ${idx + 1}`}
                        onClick={() => handleRemoveInPersonItem(idx)}
                        className="inline-flex items-center justify-center rounded-lg border border-[#CBD3C1] p-2 text-[#8B7A6C] hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#CBD3C1] pt-3">
            <div className="text-xs text-[#3C2E26]">
              Total estimado (frete R$ 0,00):{" "}
              <strong className="text-sm">{formatCentsToBrl(estimatedSubtotalCents)}</strong>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  resetInPersonForm();
                  setShowInPersonForm(false);
                }}
                className="rounded-lg border border-[#CBD3C1] px-3 py-1.5 text-xs font-medium text-[#8B7A6C] hover:text-[#3C2E26]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submittingInPerson || coffees.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#92A38D] px-4 py-1.5 text-xs font-semibold text-[#FFFDF8] hover:bg-[#92A38D]/90 disabled:opacity-60"
              >
                {submittingInPerson ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Confirmar Venda Presencial
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <div className="flex justify-center py-12 text-[#8B7A6C]">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : orders.length === 0 ? (
        <div className="conserva-card p-10 text-center text-sm text-[#8B7A6C]">
          Nenhum pedido recebido ainda.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const isPendingShipping = order.status === "AWAITING_SHIPPING";
            const isPaid = order.status === "PAID";
            const isInPerson = order.provider === "IN_PERSON";
            const hasWhatsapp = order.customerWhatsapp.trim().length > 0;
            const hasFullAddress =
              order.shippingCity.trim().length > 0 || order.shippingCep.trim().length > 0;
            const statusLabel = isPaid
              ? isInPerson
                ? "Pago Presencialmente"
                : "Pago via Pix"
              : (STATUS_LABEL[order.status] ?? order.status);

            const checkoutUrl = getCheckoutLink(order.accessToken);
            const waUrl =
              order.shippingCents !== null && order.totalCents !== null
                ? buildWhatsappOrderLink({
                    whatsapp: order.customerWhatsapp,
                    customerName: order.customerName,
                    checkoutUrl,
                    shippingCents: order.shippingCents,
                    totalCents: order.totalCents,
                  })
                : `https://wa.me/${normalizeWhatsappDigits(order.customerWhatsapp)}`;

            return (
              <div
                key={order.id}
                className={`conserva-card p-5 ${
                  isPendingShipping ? "border-2 border-amber-700/60" : ""
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#CBD3C1] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#3C2E26]">
                        Pedido #{order.id.slice(-6).toUpperCase()}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isPendingShipping
                            ? "bg-amber-800 text-[#FFFDF8]"
                            : isPaid
                              ? "bg-[#92A38D] text-[#FFFDF8]"
                              : "bg-[#FAF5EE] text-[#3C2E26]"
                        }`}
                      >
                        {isPendingShipping && <AlertCircle className="h-3 w-3" />}
                        {statusLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#8B7A6C]">
                      {new Date(order.createdAt).toLocaleString("pt-BR")}
                    </p>
                  </div>

                  <div className="text-right text-xs">
                    <p className="text-[#8B7A6C]">
                      Subtotal: <strong>{formatCentsToBrl(order.subtotalCents)}</strong>
                    </p>
                    <p className="text-[#8B7A6C]">
                      Frete
                      {order.shippingService
                        ? isInPerson
                          ? ` (${order.shippingService})`
                          : ` (${order.shippingCarrier ?? "Correios"} ${order.shippingService}${
                              order.shippingDeliveryDays
                                ? ` · ${order.shippingDeliveryDays}d úteis`
                                : ""
                            })`
                        : ""}
                      :{" "}
                      <strong>
                        {order.shippingCents !== null
                          ? formatCentsToBrl(order.shippingCents)
                          : "A definir"}
                      </strong>
                    </p>
                    {order.totalCents !== null && (
                      <p className="text-sm font-bold text-[#3C2E26]">
                        Total: {formatCentsToBrl(order.totalCents)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-[#3C2E26]">{order.customerName}</p>
                    <p className="text-[#8B7A6C]">{order.customerEmail}</p>
                    {hasWhatsapp && (
                      <p className="text-[#8B7A6C]">WhatsApp: {order.customerWhatsapp}</p>
                    )}
                    <p className="text-[#8B7A6C]">
                      {hasFullAddress
                        ? `${order.shippingAddress}, ${order.shippingNeighborhood} — ${order.shippingCity}/${order.shippingUf} · CEP ${order.shippingCep}`
                        : order.shippingAddress || "Entrega Presencial"}
                    </p>
                  </div>

                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-[#3C2E26]">Itens:</p>
                    {order.items.map((item) => (
                      <p key={item.id} className="text-[#8B7A6C]">
                        {item.quantity}x {item.productName} (
                        {formatCentsToBrl(item.unitPriceCents * item.quantity)})
                      </p>
                    ))}
                  </div>
                </div>

                {/* Ações do admin */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#CBD3C1] pt-3">
                  {order.status !== "PAID" && order.status !== "CANCELLED" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Frete R$ (ex.: 22.50)"
                        value={
                          shippingInputs[order.id] ??
                          (order.shippingCents !== null
                            ? (order.shippingCents / 100).toFixed(2)
                            : "")
                        }
                        onChange={(e) =>
                          setShippingInputs((prev) => ({
                            ...prev,
                            [order.id]: e.target.value,
                          }))
                        }
                        className="conserva-input !w-40"
                      />
                      <button
                        type="button"
                        disabled={savingOrderId === order.id}
                        onClick={() => handleSaveShipping(order.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#3C2E26] px-3 py-2 text-xs font-semibold text-[#FFFDF8] hover:bg-[#3C2E26]/90 disabled:opacity-60"
                      >
                        {savingOrderId === order.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Truck className="h-3.5 w-3.5" />
                        )}
                        Salvar Frete e Liberar Link
                      </button>

                      <button
                        type="button"
                        disabled={completingOrderId === order.id}
                        onClick={() => handleCompleteInPerson(order.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#92A38D] px-3 py-2 text-xs font-semibold text-[#FFFDF8] hover:bg-[#92A38D]/90 disabled:opacity-60"
                      >
                        {completingOrderId === order.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <HandCoins className="h-3.5 w-3.5" />
                        )}
                        Concluir Presencialmente
                      </button>
                    </div>
                  ) : (
                    <div />
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {!isInPerson && (
                      <button
                        type="button"
                        onClick={() => handleCopyLink(order.id, order.accessToken)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD3C1] bg-[#FAF5EE] px-3 py-1.5 text-xs font-medium text-[#3C2E26] hover:bg-[#CBD3C1]/40"
                      >
                        {copiedOrderId === order.id ? (
                          <Check className="h-3.5 w-3.5 text-[#92A38D]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedOrderId === order.id ? "Link copiado!" : "Copiar link checkout"}
                      </button>
                    )}

                    {hasWhatsapp && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#92A38D] px-3 py-1.5 text-xs font-semibold text-[#FFFDF8] hover:bg-[#92A38D]/90"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Enviar no WhatsApp
                      </a>
                    )}

                    {order.status !== "PAID" && order.status !== "CANCELLED" && (
                      <button
                        type="button"
                        onClick={() => handleCancelOrder(order.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#CBD3C1] px-2.5 py-1.5 text-xs text-[#8B7A6C] hover:text-red-700"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancelar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
