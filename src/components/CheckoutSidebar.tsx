"use client";

import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Minus,
  Plus,
  QrCode,
  ShoppingCart,
  Trash2,
  Truck,
} from "lucide-react";
import type { PublicProductDTO } from "@/services/product-service";
import type { PublicOrderDTO } from "@/services/order-service";
import type {
  ShippingQuoteOptionDTO,
  ShippingQuoteResultDTO,
} from "@/services/shipping-service";
import { BRAZILIAN_UFS, formatCentsToBrl } from "@/lib/format";

export interface CartItem {
  product: PublicProductDTO;
  quantity: number;
}

interface CheckoutSidebarProps {
  cart: CartItem[];
  activeOrder: PublicOrderDTO | null;
  onUpdateQuantity: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onOrderCreated: (order: PublicOrderDTO) => void;
  onResetOrder: () => void;
}

interface ShippingQuoteState {
  quoteKey: string;
  loading: boolean;
  available: boolean;
  options: ShippingQuoteOptionDTO[];
}

export function CheckoutSidebar({
  cart,
  activeOrder,
  onUpdateQuantity,
  onRemoveItem,
  onOrderCreated,
  onResetOrder,
}: CheckoutSidebarProps) {
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerWhatsapp, setCustomerWhatsapp] = useState("");
  const [shippingCep, setShippingCep] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [shippingNeighborhood, setShippingNeighborhood] = useState("");
  const [shippingCity, setShippingCity] = useState("");
  const [shippingUf, setShippingUf] = useState("");

  const [shippingQuote, setShippingQuote] = useState<ShippingQuoteState>({
    quoteKey: "",
    loading: false,
    available: false,
    options: [],
  });
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [generatingPix, setGeneratingPix] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);

  const subtotalCents = cart.reduce(
    (sum, item) => sum + item.product.priceCents * item.quantity,
    0
  );

  const cepDigits = shippingCep.replace(/\D/g, "");
  const cartItemsSignature = cart
    .map((item) => `${item.product.id}:${item.quantity}`)
    .sort()
    .join("|");
  const currentQuoteKey =
    cepDigits.length === 8 && cart.length > 0 ? `${cepDigits}::${cartItemsSignature}` : "";

  useEffect(() => {
    if (!currentQuoteKey || activeOrder) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setShippingQuote({
        quoteKey: currentQuoteKey,
        loading: true,
        available: false,
        options: [],
      });

      fetch("/api/shipping/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          cep: cepDigits,
          items: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
          })),
        }),
      })
        .then(async (res) => {
          if (!res.ok) {
            setShippingQuote({
              quoteKey: currentQuoteKey,
              loading: false,
              available: false,
              options: [],
            });
            setSelectedServiceId(null);
            return;
          }
          const data = (await res.json()) as ShippingQuoteResultDTO;
          const opts = data.available && Array.isArray(data.options) ? data.options : [];
          setShippingQuote({
            quoteKey: currentQuoteKey,
            loading: false,
            available: data.available && opts.length > 0,
            options: opts,
          });
          setSelectedServiceId((prev) =>
            opts.some((o) => o.serviceId === prev) ? prev : (opts[0]?.serviceId ?? null)
          );
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setShippingQuote({
            quoteKey: currentQuoteKey,
            loading: false,
            available: false,
            options: [],
          });
          setSelectedServiceId(null);
        });
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [activeOrder, cart, cepDigits, currentQuoteKey]);

  const quoteReadyForCurrentCart =
    Boolean(currentQuoteKey) &&
    shippingQuote.quoteKey === currentQuoteKey &&
    !shippingQuote.loading;

  const isQuotingShipping = Boolean(currentQuoteKey) && !quoteReadyForCurrentCart;

  const activeShippingOptions =
    quoteReadyForCurrentCart && shippingQuote.available ? shippingQuote.options : [];

  const selectedShippingOption =
    activeShippingOptions.find((opt) => opt.serviceId === selectedServiceId) ??
    activeShippingOptions[0] ??
    null;

  const previewTotalCents =
    subtotalCents + (selectedShippingOption ? selectedShippingOption.priceCents : 0);

  useEffect(() => {
    if (!activeOrder || activeOrder.status === "PAID" || activeOrder.status === "CANCELLED") {
      return;
    }

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(activeOrder.accessToken)}`);
        if (!res.ok) return;
        const data = (await res.json()) as { order?: PublicOrderDTO };
        if (data.order) {
          onOrderCreated(data.order);
        }
      } catch {
        // Silencioso durante polling
      }
    }, 6000);

    return () => clearInterval(interval);
  }, [activeOrder, onOrderCreated]);

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) return;

    if (activeShippingOptions.length > 0 && !selectedShippingOption) {
      setErrorMessage("Selecione uma opção de envio dos Correios (PAC ou SEDEX).");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
          })),
          customerName,
          customerEmail,
          customerWhatsapp,
          shippingCep,
          shippingAddress,
          shippingNeighborhood,
          shippingCity,
          shippingUf,
          shippingServiceId: selectedShippingOption?.serviceId ?? undefined,
        }),
      });

      const data = (await res.json()) as { order?: PublicOrderDTO; error?: string };
      if (!res.ok || !data.order) {
        setErrorMessage(data.error ?? "Não foi possível criar o pedido.");
        return;
      }

      onOrderCreated(data.order);
    } catch {
      setErrorMessage("Erro de conexão ao enviar pedido. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGeneratePix() {
    if (!activeOrder) return;
    setGeneratingPix(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(activeOrder.accessToken)}/pix`, {
        method: "POST",
      });
      const data = (await res.json()) as { order?: PublicOrderDTO; error?: string };
      if (!res.ok || !data.order) {
        setErrorMessage(data.error ?? "Não foi possível gerar o Pix.");
        return;
      }
      onOrderCreated(data.order);
    } catch {
      setErrorMessage("Erro de conexão ao gerar QR Code Pix.");
    } finally {
      setGeneratingPix(false);
    }
  }

  async function handleCopyPix() {
    if (!activeOrder?.qrCode) return;
    try {
      await navigator.clipboard.writeText(activeOrder.qrCode);
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      // Fallback silencioso
    }
  }

  return (
    <aside className="flex h-full flex-col border-l border-[#E4D9C5] bg-[#FFFEFA]">
      <div className="flex items-center justify-between border-b border-[#E4D9C5] px-5 py-4">
        <div className="flex items-center gap-2">
          <ShoppingCart className="h-5 w-5 text-[#9C7225]" />
          <h2 className="conserva-heading text-lg font-bold">Seu Pedido</h2>
        </div>
        {!activeOrder && cart.length > 0 && (
          <span className="rounded-full bg-[#031C2E] px-2.5 py-0.5 text-xs font-semibold text-[#D7AE61]">
            {cart.reduce((sum, item) => sum + item.quantity, 0)}{" "}
            {cart.reduce((sum, item) => sum + item.quantity, 0) === 1 ? "pote" : "potes"}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {errorMessage && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMessage}
          </div>
        )}

        {activeOrder ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E4D9C5] bg-[#FAF7F2] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-[#5B6470]">
                  Pedido #{activeOrder.id.slice(-6).toUpperCase()}
                </span>
                {activeOrder.status === "PAID" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Pago
                  </span>
                )}
                {activeOrder.status === "AWAITING_SHIPPING" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                    <Clock className="h-3.5 w-3.5" />
                    Calculando frete
                  </span>
                )}
                {activeOrder.status === "READY_FOR_PAYMENT" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#9C7225]/15 px-2.5 py-0.5 text-xs font-semibold text-[#031C2E]">
                    Pronto para Pix
                  </span>
                )}
                {activeOrder.status === "PENDING_PAYMENT" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                    Aguardando Pix
                  </span>
                )}
              </div>

              <ul className="mt-3 space-y-1 border-t border-[#E4D9C5] pt-3 text-xs">
                {activeOrder.items.map((item) => (
                  <li key={item.id} className="flex justify-between">
                    <span>
                      {item.quantity}x {item.productName}
                    </span>
                    <span className="font-medium">
                      {formatCentsToBrl(item.unitPriceCents * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-3 space-y-1 border-t border-[#E4D9C5] pt-3 text-xs">
                <div className="flex justify-between text-[#5B6470]">
                  <span>Subtotal</span>
                  <span>{formatCentsToBrl(activeOrder.subtotalCents)}</span>
                </div>
                <div className="flex justify-between text-[#5B6470]">
                  <span>
                    Frete ({activeOrder.shippingUf})
                    {activeOrder.shippingCarrier && activeOrder.shippingService
                      ? ` • ${activeOrder.shippingCarrier} ${activeOrder.shippingService}`
                      : ""}
                  </span>
                  <span>
                    {activeOrder.shippingCents !== null
                      ? formatCentsToBrl(activeOrder.shippingCents)
                      : "A calcular"}
                  </span>
                </div>
                <div className="flex justify-between pt-1 text-sm font-bold text-[#031C2E]">
                  <span>Total</span>
                  <span>
                    {activeOrder.totalCents !== null
                      ? formatCentsToBrl(activeOrder.totalCents)
                      : "Aguardando frete"}
                  </span>
                </div>
              </div>
            </div>

            {activeOrder.status === "AWAITING_SHIPPING" && (
              <div className="rounded-xl border border-[#E4D9C5] bg-[#FAF7F2] p-4 text-xs leading-relaxed text-[#5B6470]">
                Recebemos seu pedido! Nossa equipe está calculando o frete para{" "}
                <strong>
                  {activeOrder.shippingCity}/{activeOrder.shippingUf}
                </strong>{" "}
                e você receberá um e-mail assim que o Pix for liberado.
              </div>
            )}

            {activeOrder.status === "READY_FOR_PAYMENT" && (
              <button
                type="button"
                disabled={generatingPix}
                onClick={handleGeneratePix}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#031C2E] px-4 py-3 text-sm font-semibold text-[#FFFEFA] transition-colors hover:bg-[#9C7225] disabled:opacity-60"
              >
                {generatingPix ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <QrCode className="h-4 w-4" />
                )}
                <span>Gerar QR Code Pix</span>
              </button>
            )}

            {activeOrder.status === "PENDING_PAYMENT" && activeOrder.qrCode && (
              <div className="space-y-3 rounded-xl border border-[#E4D9C5] bg-[#FAF7F2] p-4 text-center">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#9C7225]">
                  Escaneie ou copie o código Pix
                </p>

                {activeOrder.qrCodeBase64 && (
                  <img
                    src={`data:image/png;base64,${activeOrder.qrCodeBase64}`}
                    alt="QR Code Pix"
                    className="mx-auto h-48 w-48 rounded-lg border border-[#E4D9C5] bg-white p-2"
                  />
                )}

                <div className="rounded-lg border border-[#E4D9C5] bg-[#FFFEFA] p-2 text-left font-mono text-[11px] break-all text-[#5B6470]">
                  {activeOrder.qrCode}
                </div>

                <button
                  type="button"
                  onClick={handleCopyPix}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#031C2E] px-3 py-2 text-xs font-semibold text-[#FFFEFA] hover:bg-[#9C7225]"
                >
                  {copiedPix ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>Código Pix copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>Copiar Pix Copia e Cola</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {activeOrder.status === "PAID" && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs leading-relaxed text-emerald-900">
                Pagamento confirmado! Muito obrigado por escolher nossas conservas artesanais.
                Prepararemos seu pedido com todo cuidado.
              </div>
            )}

            <button
              type="button"
              onClick={onResetOrder}
              className="w-full rounded-lg border border-[#E4D9C5] px-3 py-2 text-xs font-medium text-[#5B6470] hover:bg-[#FAF7F2] hover:text-[#031C2E]"
            >
              Fazer novo pedido
            </button>
          </div>
        ) : cart.length === 0 ? (
          <div className="flex min-h-[260px] flex-col items-center justify-center text-center text-sm text-[#5B6470]">
            <ShoppingCart className="mb-3 h-10 w-10 text-[#E4D9C5]" />
            <p className="font-medium text-[#031C2E]">Seu carrinho está vazio</p>
            <p className="mt-1 text-xs">
              Escolha suas conservas favoritas e adicione ao pedido para calcular o frete e pagar via Pix.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmitOrder} className="space-y-4">
            <ul className="space-y-2.5">
              {cart.map((item) => (
                <li
                  key={item.product.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#E4D9C5] bg-[#FAF7F2] p-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[#031C2E]">
                      {item.product.name}
                    </p>
                    <p className="text-[#5B6470]">
                      {formatCentsToBrl(item.product.priceCents)} un.
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Remover uma unidade de ${item.product.name}`}
                      onClick={() => onUpdateQuantity(item.product.id, -1)}
                      className="rounded border border-[#E4D9C5] bg-[#FFFEFA] p-1 text-[#031C2E]"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center font-semibold">{item.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Adicionar uma unidade de ${item.product.name}`}
                      disabled={item.quantity >= item.product.stock}
                      onClick={() => onUpdateQuantity(item.product.id, 1)}
                      className="rounded border border-[#E4D9C5] bg-[#FFFEFA] p-1 text-[#031C2E] disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Excluir ${item.product.name}`}
                      onClick={() => onRemoveItem(item.product.id)}
                      className="ml-1 rounded p-1 text-[#5B6470] hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="space-y-1 rounded-lg border border-[#E4D9C5] bg-[#FAF7F2] p-3 text-xs">
              <div className="flex justify-between text-[#5B6470]">
                <span>Subtotal</span>
                <span className="font-semibold text-[#031C2E]">
                  {formatCentsToBrl(subtotalCents)}
                </span>
              </div>

              {isQuotingShipping && (
                <div className="flex items-center justify-between text-[#5B6470]">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin text-[#9C7225]" />
                    Consultando Correios...
                  </span>
                  <span>...</span>
                </div>
              )}

              {!isQuotingShipping && selectedShippingOption && (
                <>
                  <div className="flex justify-between text-[#5B6470]">
                    <span>
                      {selectedShippingOption.carrier} {selectedShippingOption.serviceName} (
                      {selectedShippingOption.deliveryDays} dias úteis)
                    </span>
                    <span className="font-semibold text-[#031C2E]">
                      {formatCentsToBrl(selectedShippingOption.priceCents)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#E4D9C5] pt-1.5 text-sm font-bold text-[#031C2E]">
                    <span>Total com frete</span>
                    <span>{formatCentsToBrl(previewTotalCents)}</span>
                  </div>
                </>
              )}

              {!isQuotingShipping && !selectedShippingOption && (
                <div className="flex justify-between text-[#5B6470]">
                  <span>Frete</span>
                  <span>
                    {cepDigits.length === 8
                      ? "Sob consulta da equipe"
                      : "Informe o CEP abaixo"}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2.5 border-t border-[#E4D9C5] pt-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6470]">
                Dados para Entrega & Pix
              </p>

              <input
                type="text"
                required
                placeholder="Nome completo"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="conserva-input"
              />

              <input
                type="email"
                required
                placeholder="E-mail"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                className="conserva-input"
              />

              <input
                type="tel"
                required
                placeholder="WhatsApp (ex: 11999998888)"
                value={customerWhatsapp}
                onChange={(e) => setCustomerWhatsapp(e.target.value)}
                className="conserva-input"
              />

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="CEP"
                  value={shippingCep}
                  onChange={(e) => setShippingCep(e.target.value)}
                  className="conserva-input"
                />
                <select
                  required
                  value={shippingUf}
                  onChange={(e) => setShippingUf(e.target.value)}
                  className="conserva-input"
                >
                  <option value="">UF</option>
                  {BRAZILIAN_UFS.map((item) => (
                    <option key={item.uf} value={item.uf}>
                      {item.uf}
                    </option>
                  ))}
                </select>
              </div>

              {!isQuotingShipping && activeShippingOptions.length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-[#E4D9C5] bg-[#FAF7F2] p-2.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5B6470]">
                    <Truck className="h-3.5 w-3.5 text-[#9C7225]" />
                    <span>Opções dos Correios</span>
                  </p>
                  {activeShippingOptions.map((option) => {
                    const checked = selectedShippingOption?.serviceId === option.serviceId;
                    return (
                      <label
                        key={option.serviceId}
                        className={`flex cursor-pointer items-center justify-between rounded-md border px-2.5 py-2 text-xs transition-colors ${
                          checked
                            ? "border-[#9C7225] bg-[#FFFEFA] font-semibold text-[#031C2E]"
                            : "border-transparent bg-transparent text-[#5B6470] hover:bg-[#FFFEFA]/70"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="shippingServiceId"
                            checked={checked}
                            onChange={() => setSelectedServiceId(option.serviceId)}
                            className="accent-[#9C7225]"
                          />
                          <span>
                            {option.serviceName} ({option.deliveryDays} dias úteis)
                          </span>
                        </span>
                        <span className="font-semibold text-[#031C2E]">
                          {formatCentsToBrl(option.priceCents)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              <input
                type="text"
                required
                placeholder="Endereço (rua, número, complemento)"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                className="conserva-input"
              />

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Bairro"
                  value={shippingNeighborhood}
                  onChange={(e) => setShippingNeighborhood(e.target.value)}
                  className="conserva-input"
                />
                <input
                  type="text"
                  required
                  placeholder="Cidade"
                  value={shippingCity}
                  onChange={(e) => setShippingCity(e.target.value)}
                  className="conserva-input"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || isQuotingShipping}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#031C2E] px-4 py-3 text-sm font-semibold text-[#FFFEFA] transition-colors hover:bg-[#9C7225] disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {submitting
                  ? "Processando..."
                  : selectedShippingOption
                    ? "Finalizar Pedido e Gerar Pix"
                    : "Enviar Pedido para Cálculo de Frete"}
              </span>
            </button>
          </form>
        )}
      </div>
    </aside>
  );
}
