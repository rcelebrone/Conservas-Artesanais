import crypto from "node:crypto";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createMercadoPagoPixPayment,
  formatMercadoPagoExpiration,
  getMercadoPagoPayment,
  isMercadoPagoConfigured,
  verifyMercadoPagoSignature,
} from "@/lib/mercadopago";

const mockPrisma = vi.hoisted(() => ({
  product: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
  shippingRate: {
    findUnique: vi.fn(),
  },
  systemSetting: {
    findUnique: vi.fn().mockResolvedValue(null),
  },
  order: {
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}));

const mockMailer = vi.hoisted(() => ({
  sendAdminOrderNotificationEmail: vi.fn().mockResolvedValue(undefined),
  sendCustomerShippingReadyEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/mailer", () => mockMailer);

import {
  cancelOrderByAdmin,
  createOrder,
  generatePixForReadyOrder,
  listAdminOrders,
  processMercadoPagoPaymentWebhook,
  setOrderShippingByAdmin,
} from "@/services/order-service";
import { POST as createOrderPost } from "@/app/api/orders/route";
import { GET as getOrderByTokenGet } from "@/app/api/orders/[token]/route";
import { POST as generateOrderPixPost } from "@/app/api/orders/[token]/pix/route";
import { POST as mpWebhookPost } from "@/app/api/webhooks/mercadopago/route";

const MP_TOKEN = "APP_USR-998877665544332211-live-token";
const MP_WEBHOOK_SECRET = "webhook-secret-cafe-zen-0123456789abcdef";

function buildMpSignature(dataId: string, secret: string, tsSec: number, requestId = "req-1") {
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${tsSec};`;
  const v1 = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  return `ts=${tsSec},v1=${v1}`;
}

describe("Orders, Shipping Fallback & Mercado Pago Pix", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MERCADO_PAGO_ACCESS_TOKEN = MP_TOKEN;
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = MP_WEBHOOK_SECRET;
    process.env.APP_PUBLIC_URL = "https://cafezen.rcelebrone.com";
  });

  it("valida assinatura HMAC-SHA256 do Mercado Pago e formato de expiração", () => {
    expect(isMercadoPagoConfigured()).toBe(true);
    expect(
      isMercadoPagoConfigured({
        MERCADO_PAGO_ACCESS_TOKEN: "APP_USR-exemplo-token",
        MERCADO_PAGO_WEBHOOK_SECRET: MP_WEBHOOK_SECRET,
      })
    ).toBe(false);

    const nowMs = 1_700_000_000_000;
    const tsSec = Math.floor(nowMs / 1000);
    const sig = buildMpSignature("987654321", MP_WEBHOOK_SECRET, tsSec, "req-xyz");

    expect(
      verifyMercadoPagoSignature({
        xSignature: sig,
        xRequestId: "req-xyz",
        dataId: "987654321",
        secret: MP_WEBHOOK_SECRET,
        nowMs,
      })
    ).toBe(true);

    // Assinatura expirada (>15 min)
    expect(
      verifyMercadoPagoSignature({
        xSignature: sig,
        xRequestId: "req-xyz",
        dataId: "987654321",
        secret: MP_WEBHOOK_SECRET,
        nowMs: nowMs + 20 * 60 * 1000,
      })
    ).toBe(false);

    expect(formatMercadoPagoExpiration(new Date("2026-11-25T12:00:00.000Z"))).toBe(
      "2026-11-25T12:00:00.000+00:00"
    );
  });

  it("cria cobrança Pix e consulta pagamento via Mercado Pago", async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        id: 554433,
        status: "pending",
        point_of_interaction: {
          transaction_data: {
            qr_code: "00020126580014BR.GOV.BCB.PIX",
            qr_code_base64: "iVBORw0KGgo=",
            ticket_url: "https://mercadopago.com.br/payments/554433/ticket",
          },
        },
      }),
    });

    const created = await createMercadoPagoPixPayment(
      {
        accessToken: MP_TOKEN,
        amountReais: 79.9,
        description: "Pedido Café Zen",
        externalReference: "ord_1",
        idempotencyKey: "idem-1",
        expiresAt: new Date("2026-11-25T13:00:00.000Z"),
        payerEmail: "cliente@example.com",
        payerName: "Maria Silva",
        notificationUrl: "https://cafezen.rcelebrone.com/api/webhooks/mercadopago",
      },
      mockFetch as unknown as typeof fetch
    );

    expect(created.id).toBe("554433");
    expect(created.qrCode).toContain("BR.GOV.BCB.PIX");

    const mockGetFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        id: 554433,
        status: "approved",
        payment_method_id: "pix",
        currency_id: "BRL",
        transaction_amount: 79.9,
        external_reference: "ord_1",
      }),
    });

    const details = await getMercadoPagoPayment(
      "554433",
      MP_TOKEN,
      mockGetFetch as unknown as typeof fetch
    );
    expect(details.status).toBe("approved");
    expect(details.transactionAmount).toBe(79.9);

    // Erro HTTP do Mercado Pago
    const mockErrFetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ error: "bad_request", message: "invalid payer" }),
    });
    await expect(
      createMercadoPagoPixPayment(
        {
          accessToken: MP_TOKEN,
          amountReais: 50,
          description: "Teste",
          externalReference: "ord_err",
          idempotencyKey: "idem-err",
          expiresAt: new Date("2026-11-25T13:00:00.000Z"),
          payerEmail: "c@example.com",
        },
        mockErrFetch as unknown as typeof fetch
      )
    ).rejects.toThrow(/HTTP 400/);

    await expect(getMercadoPagoPayment("abc-invalid", MP_TOKEN)).rejects.toThrow(/inválido/i);
  });

  it("cria pedido AWAITING_SHIPPING quando UF não tem frete configurado e notifica admin", async () => {
    mockPrisma.product.findMany.mockResolvedValue([
      { id: "cof_1", name: "Catuaí Zen", priceCents: 5500, stock: 10, active: true },
    ]);
    mockPrisma.shippingRate.findUnique.mockResolvedValue(null);
    mockPrisma.order.create.mockImplementation(async ({ data }) => ({
      id: "ord_pending_1",
      ...data,
      qrCode: null,
      qrCodeBase64: null,
      ticketUrl: null,
      pixExpiresAt: null,
      paidAt: null,
      createdAt: new Date(),
      items: [
        {
          id: "item_1",
          productId: "cof_1",
          productName: "Catuaí Zen",
          unitPriceCents: 5500,
          quantity: 2,
        },
      ],
    }));

    const order = await createOrder(
      {
        items: [{ productId: "cof_1", quantity: 2 }],
        customerName: "João Café",
        customerEmail: "joao@example.com",
        customerWhatsapp: "11999998888",
        shippingCep: "69000000",
        shippingAddress: "Av. Central, 100",
        shippingNeighborhood: "Centro",
        shippingCity: "Manaus",
        shippingUf: "AM",
      },
      { appBaseUrl: "https://cafezen.rcelebrone.com" }
    );

    expect(order.status).toBe("AWAITING_SHIPPING");
    expect(order.subtotalCents).toBe(11000);
    expect(order.shippingCents).toBeNull();
    expect(order.qrCode).toBeNull();
    expect(mockMailer.sendAdminOrderNotificationEmail).toHaveBeenCalledTimes(1);

    // Estoque insuficiente -> 409
    mockPrisma.product.findMany.mockResolvedValueOnce([
      { id: "cof_1", name: "Catuaí Zen", priceCents: 5500, stock: 1, active: true },
    ]);
    await expect(
      createOrder(
        {
          items: [{ productId: "cof_1", quantity: 5 }],
          customerName: "João Café",
          customerEmail: "joao@example.com",
          customerWhatsapp: "11999998888",
          shippingCep: "69000000",
          shippingAddress: "Av. Central, 100",
          shippingNeighborhood: "Centro",
          shippingCity: "Manaus",
          shippingUf: "AM",
        },
        { appBaseUrl: "https://cafezen.rcelebrone.com" }
      )
    ).rejects.toThrow(/Estoque insuficiente/);

    // Cotação Correios disponível -> gera Pix imediatamente
    const prevMe = process.env.MELHOR_ENVIO_TOKEN;
    process.env.MELHOR_ENVIO_TOKEN = "me-live-token-0123456789abcdef";
    mockPrisma.product.findMany.mockResolvedValue([
      {
        id: "cof_1",
        name: "Catuaí Zen",
        priceCents: 5500,
        weightGrams: 250,
        packageLengthCm: null,
        packageWidthCm: null,
        packageHeightCm: null,
        stock: 10,
        active: true,
      },
    ]);
    mockPrisma.order.create.mockResolvedValueOnce({
      id: "ord_sp_1",
      accessToken: "tok_sp_1234567890123456",
      status: "READY_FOR_PAYMENT",
      customerName: "Maria SP",
      customerEmail: "maria@example.com",
      customerWhatsapp: "11999998888",
      shippingCep: "01001000",
      shippingAddress: "Av. Paulista, 100",
      shippingNeighborhood: "Bela Vista",
      shippingCity: "São Paulo",
      shippingUf: "SP",
      subtotalCents: 5500,
      discountPct: 0,
      discountCents: 0,
      shippingCents: 1800,
      shippingCarrier: "Correios",
      shippingService: "PAC",
      shippingDeliveryDays: 5,
      totalCents: 7300,
      qrCode: null,
      qrCodeBase64: null,
      ticketUrl: null,
      pixExpiresAt: null,
      paidAt: null,
      createdAt: new Date(),
      items: [],
    });
    mockPrisma.order.update.mockResolvedValueOnce({
      id: "ord_sp_1",
      accessToken: "tok_sp_1234567890123456",
      status: "PENDING_PAYMENT",
      customerName: "Maria SP",
      customerEmail: "maria@example.com",
      customerWhatsapp: "11999998888",
      shippingCep: "01001000",
      shippingAddress: "Av. Paulista, 100",
      shippingNeighborhood: "Bela Vista",
      shippingCity: "São Paulo",
      shippingUf: "SP",
      subtotalCents: 5500,
      discountPct: 0,
      discountCents: 0,
      shippingCents: 1800,
      shippingCarrier: "Correios",
      shippingService: "PAC",
      shippingDeliveryDays: 5,
      totalCents: 7300,
      qrCode: "000201PIXSP",
      qrCodeBase64: "BASE64SP",
      ticketUrl: null,
      pixExpiresAt: new Date(Date.now() + 1800_000),
      paidAt: null,
      createdAt: new Date(),
      items: [],
    });
    const mockSpPixFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [
          { id: 1, name: "PAC", price: "18.00", delivery_time: 5, error: null },
        ],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({
          id: 112233,
          status: "pending",
          point_of_interaction: {
            transaction_data: { qr_code: "000201PIXSP", qr_code_base64: "BASE64SP" },
          },
        }),
      });
    const spOrder = await createOrder(
      {
        items: [{ productId: "cof_1", quantity: 1 }],
        customerName: "Maria SP",
        customerEmail: "maria@example.com",
        customerWhatsapp: "11999998888",
        shippingCep: "01001000",
        shippingAddress: "Av. Paulista, 100",
        shippingNeighborhood: "Bela Vista",
        shippingCity: "São Paulo",
        shippingUf: "SP",
        shippingServiceId: 1,
      },
      {
        appBaseUrl: "https://cafezen.rcelebrone.com",
        fetchImpl: mockSpPixFetch as unknown as typeof fetch,
      }
    );
    expect(spOrder.status).toBe("PENDING_PAYMENT");
    expect(spOrder.totalCents).toBe(7300);

    // Cotação disponível sem Mercado Pago configurado -> 503 sem criar pedido órfão
    const prevMp = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    process.env.MERCADO_PAGO_ACCESS_TOKEN = "";
    await expect(
      createOrder(
        {
          items: [{ productId: "cof_1", quantity: 1 }],
          customerName: "Maria SP",
          customerEmail: "maria@example.com",
          customerWhatsapp: "11999998888",
          shippingCep: "01001000",
          shippingAddress: "Av. Paulista, 100",
          shippingNeighborhood: "Bela Vista",
          shippingCity: "São Paulo",
          shippingUf: "SP",
          shippingServiceId: 1,
        },
        {
          appBaseUrl: "https://cafezen.rcelebrone.com",
          fetchImpl: mockSpPixFetch as unknown as typeof fetch,
        }
      )
    ).rejects.toThrow(/Mercado Pago não configurado/i);
    process.env.MERCADO_PAGO_ACCESS_TOKEN = prevMp;
    if (prevMe === undefined) {
      delete process.env.MELHOR_ENVIO_TOKEN;
    } else {
      process.env.MELHOR_ENVIO_TOKEN = prevMe;
    }
  });

  it("admin define frete, cliente gera Pix e webhook confirma PAID com baixa de estoque", async () => {
    const baseOrder = {
      id: "ord_100",
      accessToken: "token_secret_12345678901234567890",
      status: "AWAITING_SHIPPING" as const,
      customerName: "Ana Lótus",
      customerEmail: "ana@example.com",
      customerWhatsapp: "11988887777",
      shippingCep: "01001000",
      shippingAddress: "Rua das Flores, 50",
      shippingNeighborhood: "Centro",
      shippingCity: "São Paulo",
      shippingUf: "SP",
      subtotalCents: 6000,
      shippingCents: null as number | null,
      totalCents: null as number | null,
      qrCode: null as string | null,
      qrCodeBase64: null as string | null,
      ticketUrl: null as string | null,
      pixExpiresAt: null as Date | null,
      paidAt: null as Date | null,
      createdAt: new Date(),
      items: [
        {
          id: "oi_1",
          productId: "cof_1",
          productName: "Bourbon Amarelo",
          unitPriceCents: 6000,
          quantity: 1,
        },
      ],
    };

    mockPrisma.order.findUnique.mockResolvedValueOnce(baseOrder);
    mockPrisma.order.update.mockResolvedValueOnce({
      ...baseOrder,
      status: "READY_FOR_PAYMENT",
      shippingCents: 2000,
      totalCents: 8000,
    });

    const ready = await setOrderShippingByAdmin("ord_100", 2000, {
      appBaseUrl: "https://cafezen.rcelebrone.com",
    });
    expect(ready.status).toBe("READY_FOR_PAYMENT");
    expect(ready.totalCents).toBe(8000);
    expect(mockMailer.sendCustomerShippingReadyEmail).toHaveBeenCalledTimes(1);

    // Cliente abre link e gera Pix
    mockPrisma.order.findUnique.mockResolvedValueOnce({
      ...baseOrder,
      status: "READY_FOR_PAYMENT",
      shippingCents: 2000,
      totalCents: 8000,
    });
    mockPrisma.order.update.mockResolvedValueOnce({
      ...baseOrder,
      status: "PENDING_PAYMENT",
      shippingCents: 2000,
      totalCents: 8000,
      providerPaymentId: "778899",
      qrCode: "000201PIX",
      qrCodeBase64: "BASE64IMG",
      pixExpiresAt: new Date(Date.now() + 1800_000),
    });

    const mockPixFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        id: 778899,
        status: "pending",
        point_of_interaction: {
          transaction_data: { qr_code: "000201PIX", qr_code_base64: "BASE64IMG" },
        },
      }),
    });

    const withPix = await generatePixForReadyOrder(baseOrder.accessToken, {
      fetchImpl: mockPixFetch as unknown as typeof fetch,
    });
    expect(withPix.status).toBe("PENDING_PAYMENT");
    expect(withPix.qrCode).toBe("000201PIX");

    // Webhook confirma pagamento
    const pendingOrder = {
      ...baseOrder,
      status: "PENDING_PAYMENT" as const,
      shippingCents: 2000,
      totalCents: 8000,
      providerPaymentId: "778899",
    };

    mockPrisma.order.findFirst.mockResolvedValueOnce(pendingOrder);
    mockPrisma.order.findUnique
      .mockResolvedValueOnce(pendingOrder)
      .mockResolvedValueOnce({
        ...pendingOrder,
        status: "PAID",
        paidAt: new Date(),
      });
    mockPrisma.order.update.mockResolvedValueOnce({ ...pendingOrder, status: "PAID" });
    mockPrisma.product.updateMany.mockResolvedValueOnce({ count: 1 });
    mockPrisma.$transaction.mockImplementationOnce(
      async (cb: (tx: typeof mockPrisma) => unknown) => cb(mockPrisma)
    );

    const mockGetMpFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        id: 778899,
        status: "approved",
        payment_method_id: "pix",
        currency_id: "BRL",
        transaction_amount: 80.0,
        external_reference: "ord_100",
      }),
    });

    const webhookRes = await processMercadoPagoPaymentWebhook("778899", {
      appBaseUrl: "https://cafezen.rcelebrone.com",
      fetchImpl: mockGetMpFetch as unknown as typeof fetch,
    });

    expect(webhookRes.processed).toBe(true);
    expect(webhookRes.status).toBe("approved");
    expect(mockPrisma.product.updateMany).toHaveBeenCalledWith({
      where: { id: "cof_1", stock: { gte: 1 } },
      data: { stock: { decrement: 1 } },
    });

    // Webhook com divergência de valor é ignorado (proteção financeira)
    mockPrisma.order.findFirst.mockResolvedValueOnce(pendingOrder);
    const mockMismatchFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        id: 778899,
        status: "approved",
        payment_method_id: "pix",
        currency_id: "BRL",
        transaction_amount: 1.0,
        external_reference: "ord_100",
      }),
    });
    const mismatchRes = await processMercadoPagoPaymentWebhook("778899", {
      appBaseUrl: "https://cafezen.rcelebrone.com",
      fetchImpl: mockMismatchFetch as unknown as typeof fetch,
    });
    expect(mismatchRes).toEqual({ processed: false, status: "MISMATCH_IGNORED" });

    // Pedido já CANCELLED não pode transitar para PAID (SEC-002)
    mockPrisma.order.update.mockClear();
    const cancelledOrder = { ...pendingOrder, status: "CANCELLED" as const };
    mockPrisma.order.findFirst.mockResolvedValueOnce(cancelledOrder);
    mockPrisma.order.findUnique.mockResolvedValueOnce(cancelledOrder);
    mockPrisma.$transaction.mockImplementationOnce(
      async (cb: (tx: typeof mockPrisma) => unknown) => cb(mockPrisma)
    );
    const mockPaidAfterCancelFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        id: 778899,
        status: "approved",
        payment_method_id: "pix",
        currency_id: "BRL",
        transaction_amount: 80.0,
        external_reference: "ord_100",
      }),
    });
    const cancelGuardRes = await processMercadoPagoPaymentWebhook("778899", {
      appBaseUrl: "https://cafezen.rcelebrone.com",
      fetchImpl: mockPaidAfterCancelFetch as unknown as typeof fetch,
    });
    expect(cancelGuardRes).toEqual({ processed: true, status: "approved" });
    expect(mockPrisma.order.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "ord_100" },
        data: expect.objectContaining({ status: "PAID" }),
      })
    );

    // Webhook pagamento rejeitado cancela pedido pendente; pedido inexistente retorna ORDER_NOT_FOUND
    mockPrisma.order.findFirst.mockResolvedValueOnce(pendingOrder);
    mockPrisma.order.updateMany.mockResolvedValueOnce({ count: 1 });
    const mockRejectedFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        id: 778899,
        status: "rejected",
        payment_method_id: "pix",
        currency_id: "BRL",
        transaction_amount: 80.0,
        external_reference: "ord_100",
      }),
    });
    expect(
      await processMercadoPagoPaymentWebhook("778899", {
        appBaseUrl: "https://cafezen.rcelebrone.com",
        fetchImpl: mockRejectedFetch as unknown as typeof fetch,
      })
    ).toEqual({ processed: true, status: "rejected" });

    mockPrisma.order.findFirst.mockResolvedValueOnce(null);
    const mockMissingOrderFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        id: 778899,
        status: "approved",
        payment_method_id: "pix",
        currency_id: "BRL",
        transaction_amount: 80.0,
        external_reference: null,
      }),
    });
    expect(
      await processMercadoPagoPaymentWebhook("778899", {
        appBaseUrl: "https://cafezen.rcelebrone.com",
        fetchImpl: mockMissingOrderFetch as unknown as typeof fetch,
      })
    ).toEqual({ processed: false, status: "ORDER_NOT_FOUND" });

    // Reutiliza QR Code Pix ainda válido sem recriar no MP
    mockPrisma.order.findUnique.mockResolvedValueOnce({
      ...pendingOrder,
      qrCode: "000201CACHED",
      pixExpiresAt: new Date(Date.now() + 600_000),
    });
    const cachedPix = await generatePixForReadyOrder(pendingOrder.accessToken);
    expect(cachedPix.qrCode).toBe("000201CACHED");
  });

  it("valida rotas HTTP /api/orders, /api/orders/[token] e /api/webhooks/mercadopago", async () => {
    const badOrderReq = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: [] }),
    });
    const res400 = await createOrderPost(badOrderReq);
    expect(res400.status).toBe(400);

    const shortTokenRes = await getOrderByTokenGet(
      new Request("http://localhost:3000/api/orders/abc"),
      { params: Promise.resolve({ token: "abc" }) }
    );
    expect(shortTokenRes.status).toBe(404);

    // Webhook com assinatura inválida deve retornar 401
    const badWebhookReq = new Request(
      "http://localhost:3000/api/webhooks/mercadopago?data.id=12345",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-signature": "ts=1700000000,v1=deadbeef",
        },
        body: JSON.stringify({ type: "payment", data: { id: "12345" } }),
      }
    );
    const res401 = await mpWebhookPost(badWebhookReq);
    expect(res401.status).toBe(401);

    // POST /api/orders happy path (AWAITING_SHIPPING via HTTP)
    mockPrisma.product.findMany.mockResolvedValueOnce([
      { id: "cof_http", name: "Lote HTTP", priceCents: 5000, stock: 5, active: true },
    ]);
    mockPrisma.shippingRate.findUnique.mockResolvedValueOnce(null);
    mockPrisma.order.create.mockImplementationOnce(async ({ data }) => ({
      id: "ord_http_1",
      ...data,
      qrCode: null,
      qrCodeBase64: null,
      ticketUrl: null,
      pixExpiresAt: null,
      paidAt: null,
      createdAt: new Date(),
      items: [
        {
          id: "i1",
          productId: "cof_http",
          productName: "Lote HTTP",
          unitPriceCents: 5000,
          quantity: 1,
        },
      ],
    }));

    const okOrderRes = await createOrderPost(
      new Request("http://localhost:3000/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: [{ productId: "cof_http", quantity: 1 }],
          customerName: "Pedro Zen",
          customerEmail: "pedro@example.com",
          customerWhatsapp: "11999997777",
          shippingCep: "01001000",
          shippingAddress: "Rua A, 10",
          shippingNeighborhood: "Centro",
          shippingCity: "São Paulo",
          shippingUf: "SP",
        }),
      })
    );
    expect(okOrderRes.status).toBe(201);

    // GET /api/orders/[token] happy path & POST /api/orders/[token]/pix (409 AWAITING_SHIPPING)
    mockPrisma.order.findUnique.mockResolvedValueOnce({
      id: "ord_http_1",
      accessToken: "valid_token_1234567890123456",
      status: "AWAITING_SHIPPING",
      customerName: "Pedro Zen",
      customerEmail: "pedro@example.com",
      customerWhatsapp: "11999997777",
      shippingCep: "01001000",
      shippingAddress: "Rua A, 10",
      shippingNeighborhood: "Centro",
      shippingCity: "São Paulo",
      shippingUf: "SP",
      subtotalCents: 5000,
      shippingCents: null,
      totalCents: null,
      qrCode: null,
      qrCodeBase64: null,
      ticketUrl: null,
      pixExpiresAt: null,
      paidAt: null,
      createdAt: new Date(),
      items: [],
    });
    const okGetOrder = await getOrderByTokenGet(
      new Request("http://localhost:3000/api/orders/valid_token_1234567890123456"),
      { params: Promise.resolve({ token: "valid_token_1234567890123456" }) }
    );
    expect(okGetOrder.status).toBe(200);

    mockPrisma.order.findUnique.mockResolvedValueOnce({
      id: "ord_http_1",
      accessToken: "valid_token_1234567890123456",
      status: "AWAITING_SHIPPING",
      totalCents: null,
      items: [],
    });
    const pix409 = await generateOrderPixPost(
      new Request("http://localhost:3000/api/orders/valid_token_1234567890123456/pix", {
        method: "POST",
      }),
      { params: Promise.resolve({ token: "valid_token_1234567890123456" }) }
    );
    expect(pix409.status).toBe(409);

    // POST /api/orders/[token]/pix 404 quando pedido não existe e 200 quando já PAID
    mockPrisma.order.findUnique.mockResolvedValueOnce(null);
    const pix404 = await generateOrderPixPost(
      new Request("http://localhost:3000/api/orders/missing_token_123456789012/pix", {
        method: "POST",
      }),
      { params: Promise.resolve({ token: "missing_token_123456789012" }) }
    );
    expect(pix404.status).toBe(404);

    mockPrisma.order.findUnique.mockResolvedValueOnce({
      id: "ord_paid_http",
      accessToken: "paid_token_12345678901234567",
      status: "PAID",
      customerName: "Pedro",
      customerEmail: "p@p.com",
      customerWhatsapp: "11999990000",
      shippingCep: "01001000",
      shippingAddress: "Rua 1",
      shippingNeighborhood: "Centro",
      shippingCity: "SP",
      shippingUf: "SP",
      subtotalCents: 5000,
      shippingCents: 1000,
      totalCents: 6000,
      qrCode: null,
      qrCodeBase64: null,
      ticketUrl: null,
      pixExpiresAt: null,
      paidAt: new Date(),
      createdAt: new Date(),
      items: [],
    });
    const pixPaid200 = await generateOrderPixPost(
      new Request("http://localhost:3000/api/orders/paid_token_12345678901234567/pix", {
        method: "POST",
      }),
      { params: Promise.resolve({ token: "paid_token_12345678901234567" }) }
    );
    expect(pixPaid200.status).toBe(200);

    // POST /api/orders com content-type inválido (415) e café inativo (400)
    const order415 = await createOrderPost(
      new Request("http://localhost:3000/api/orders", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "{}",
      })
    );
    expect(order415.status).toBe(415);

    mockPrisma.product.findMany.mockResolvedValueOnce([]);
    const order400Coffee = await createOrderPost(
      new Request("http://localhost:3000/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: [{ productId: "cof_inativo", quantity: 1 }],
          customerName: "Pedro Zen",
          customerEmail: "pedro@example.com",
          customerWhatsapp: "11999997777",
          shippingCep: "01001000",
          shippingAddress: "Rua A, 10",
          shippingNeighborhood: "Centro",
          shippingCity: "São Paulo",
          shippingUf: "SP",
        }),
      })
    );
    expect(order400Coffee.status).toBe(400);

    // Webhook 503 quando MP não configurado
    const prevSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = "";
    const wh503 = await mpWebhookPost(
      new Request("http://localhost:3000/api/webhooks/mercadopago", {
        method: "POST",
        body: "{}",
      })
    );
    expect(wh503.status).toBe(503);
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = prevSecret;

    // Webhook com assinatura válida e evento não-payment ignorado
    const tsNow = Math.floor(Date.now() / 1000);
    const validSig = buildMpSignature("999111", MP_WEBHOOK_SECRET, tsNow, "req-ok");
    const ignoredEventRes = await mpWebhookPost(
      new Request("http://localhost:3000/api/webhooks/mercadopago?data.id=999111", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-signature": validSig,
          "x-request-id": "req-ok",
        },
        body: JSON.stringify({ type: "merchant_order", data: { id: "999111" } }),
      })
    );
    expect(ignoredEventRes.status).toBe(200);

    // listAdminOrders ordena AWAITING_SHIPPING primeiro + cancelOrderByAdmin
    mockPrisma.order.findMany.mockResolvedValueOnce([
      {
        id: "ord_paid",
        accessToken: "t1",
        status: "PAID",
        customerName: "A",
        customerEmail: "a@a.com",
        customerWhatsapp: "11999990000",
        shippingCep: "01001000",
        shippingAddress: "Rua 1",
        shippingNeighborhood: "Bairro",
        shippingCity: "SP",
        shippingUf: "SP",
        subtotalCents: 5000,
        shippingCents: 1000,
        totalCents: 6000,
        qrCode: null,
        qrCodeBase64: null,
        ticketUrl: null,
        pixExpiresAt: null,
        paidAt: new Date(),
        createdAt: new Date("2026-11-25T10:00:00Z"),
        items: [],
      },
      {
        id: "ord_wait",
        accessToken: "t2",
        status: "AWAITING_SHIPPING",
        customerName: "B",
        customerEmail: "b@b.com",
        customerWhatsapp: "11999990001",
        shippingCep: "01001000",
        shippingAddress: "Rua 2",
        shippingNeighborhood: "Bairro",
        shippingCity: "AM",
        shippingUf: "AM",
        subtotalCents: 5000,
        shippingCents: null,
        totalCents: null,
        qrCode: null,
        qrCodeBase64: null,
        ticketUrl: null,
        pixExpiresAt: null,
        paidAt: null,
        createdAt: new Date("2026-11-24T10:00:00Z"),
        items: [],
      },
    ]);
    const adminList = await listAdminOrders();
    expect(adminList[0].id).toBe("ord_wait");

    mockPrisma.order.findUnique.mockResolvedValueOnce({
      id: "ord_wait",
      status: "AWAITING_SHIPPING",
      items: [],
    });
    mockPrisma.order.update.mockResolvedValueOnce({
      id: "ord_wait",
      accessToken: "t2",
      status: "CANCELLED",
      customerName: "B",
      customerEmail: "b@b.com",
      customerWhatsapp: "11999990001",
      shippingCep: "01001000",
      shippingAddress: "Rua 2",
      shippingNeighborhood: "Bairro",
      shippingCity: "AM",
      shippingUf: "AM",
      subtotalCents: 5000,
      shippingCents: null,
      totalCents: null,
      qrCode: null,
      qrCodeBase64: null,
      ticketUrl: null,
      pixExpiresAt: null,
      paidAt: null,
      createdAt: new Date(),
      items: [],
    });
    const cancelled = await cancelOrderByAdmin("ord_wait");
    expect(cancelled.status).toBe("CANCELLED");

    // Regras de erro: cancelar pedido pago (409) e definir frete de inexistente (404)
    mockPrisma.order.findUnique.mockResolvedValueOnce({ id: "ord_paid", status: "PAID", items: [] });
    await expect(cancelOrderByAdmin("ord_paid")).rejects.toThrow(/já pago/i);

    mockPrisma.order.findUnique.mockResolvedValueOnce(null);
    await expect(
      setOrderShippingByAdmin("ord_missing", 1500, {
        appBaseUrl: "https://cafezen.rcelebrone.com",
      })
    ).rejects.toThrow(/não encontrado/i);
  });
});
