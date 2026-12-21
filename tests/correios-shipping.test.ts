import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  CORREIOS_SERVICE_IDS,
  DEFAULT_CONTACT_EMAIL,
  DEFAULT_ORIGIN_ADDRESS,
  DEFAULT_ORIGIN_CEP,
  MELHOR_ENVIO_CALCULATE_URL,
  buildMelhorEnvioPayload,
  calculateCorreiosViaMelhorEnvio,
  clearMelhorEnvioCache,
  isMelhorEnvioConfigured,
  parseMelhorEnvioResponse,
} from "@/lib/melhor-envio";
import { clearRateLimitStore } from "@/lib/rate-limit";

const mockPrisma = vi.hoisted(() => ({
  product: {
    findMany: vi.fn(),
  },
  systemSetting: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
  order: {
    create: vi.fn(),
    update: vi.fn(),
  },
  coffeeReview: {
    findMany: vi.fn(),
  },
  orderItem: {
    findMany: vi.fn(),
  },
}));

const mockMailer = vi.hoisted(() => ({
  sendAdminOrderNotificationEmail: vi.fn().mockResolvedValue(undefined),
  sendCustomerShippingReadyEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/mailer", () => mockMailer);

import { quoteCorreiosShipping } from "@/services/shipping-service";
import { getSystemSettings, updateSystemSettings } from "@/services/settings-service";
import { createOrder, OrderServiceError } from "@/services/order-service";
import { POST as quoteShippingPost } from "@/app/api/shipping/quote/route";

const VALID_ME_TOKEN = "me-live-token-0123456789abcdef";
const VALID_MP_TOKEN = "APP_USR-998877665544332211-live-token";

const SAMPLE_MELHOR_ENVIO_RESPONSE = [
  {
    id: 2,
    name: "SEDEX",
    price: "42.00",
    custom_price: "38.90",
    delivery_time: 3,
    custom_delivery_time: 3,
    delivery_range: { min: 2, max: 4 },
    error: null,
  },
  {
    id: 1,
    name: "PAC",
    price: "24.50",
    custom_price: "22.10",
    delivery_time: 7,
    custom_delivery_time: 6,
    custom_delivery_range: { min: 5, max: 7 },
    error: null,
  },
  {
    id: 3,
    name: "Jadlog .Package",
    price: "19.00",
    delivery_time: 5,
    error: null,
  },
];

describe("Melhor Envio Client & Correios Shipping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearMelhorEnvioCache();
    clearRateLimitStore();
    delete process.env.MELHOR_ENVIO_TOKEN;
    delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
    delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
  });

  it("valida detecção de configuração do MELHOR_ENVIO_TOKEN (ausente, placeholder e válido)", () => {
    expect(isMelhorEnvioConfigured({})).toBe(false);
    expect(isMelhorEnvioConfigured({ MELHOR_ENVIO_TOKEN: "seu-token-melhor-envio" })).toBe(
      false
    );
    expect(isMelhorEnvioConfigured({ MELHOR_ENVIO_TOKEN: VALID_ME_TOKEN })).toBe(true);
  });

  it("monta payload do Melhor Envio com CEP de Atibaia, tara de 50g e defaults 11x11x17 cm", () => {
    const payload = buildMelhorEnvioPayload({
      originCep: "12940-972",
      destinationCep: "01310-100",
      products: [
        {
          id: "coffee-1",
          weightGrams: 250,
          priceCents: 5990,
          quantity: 2,
        },
        {
          id: "coffee-2",
          weightGrams: 500,
          lengthCm: 15,
          widthCm: 12,
          heightCm: 20,
          priceCents: 9900,
          quantity: 1,
        },
      ],
    });

    expect(payload.from.postal_code).toBe("12940972");
    expect(payload.to.postal_code).toBe("01310100");
    expect(payload.services).toBe("1,2");
    expect(payload.products[0]).toEqual({
      id: "coffee-1",
      width: 12,
      height: 15,
      length: 12,
      weight: 0.33, // 250g + 80g tara
      insurance_value: 59.9,
      quantity: 2,
    });
    expect(payload.products[1]).toEqual({
      id: "coffee-2",
      width: 12,
      height: 20,
      length: 15,
      weight: 0.58, // 500g + 80g tara
      insurance_value: 99,
      quantity: 1,
    });
  });

  it("filtra apenas Correios PAC (1) e SEDEX (2), descarta erros e ordena por menor preço", () => {
    const parsed = parseMelhorEnvioResponse([
      ...SAMPLE_MELHOR_ENVIO_RESPONSE,
      { id: 1, name: "PAC", price: "20.00", delivery_time: 5, error: "CEP indisponível" },
    ]);

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      serviceId: CORREIOS_SERVICE_IDS.PAC,
      carrier: "Correios",
      serviceName: "PAC",
      priceCents: 2210,
      deliveryDays: 6,
      deliveryRange: { min: 5, max: 7 },
    });
    expect(parsed[1]).toMatchObject({
      serviceId: CORREIOS_SERVICE_IDS.SEDEX,
      carrier: "Correios",
      serviceName: "SEDEX",
      priceCents: 3890,
      deliveryDays: 3,
      deliveryRange: { min: 2, max: 4 },
    });
  });

  it("chama endpoint de produção do Melhor Envio, sanitiza User-Agent e aplica cache por originCep", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_MELHOR_ENVIO_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const first = await calculateCorreiosViaMelhorEnvio(
      {
        originCep: DEFAULT_ORIGIN_CEP,
        destinationCep: "01310100",
        contactEmail: "contato@cafezen.com\r\nX-Injected: evil",
        products: [{ id: "c1", weightGrams: 250, priceCents: 5000, quantity: 1 }],
      },
      {
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: { MELHOR_ENVIO_TOKEN: VALID_ME_TOKEN },
        nowMs: 1_000_000,
      }
    );

    expect(first).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(MELHOR_ENVIO_CALCULATE_URL);
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${VALID_ME_TOKEN}`);
    expect(headers["User-Agent"]).not.toContain("\r");
    expect(headers["User-Agent"]).not.toContain("\n");

    // Segunda chamada idêntica dentro do TTL usa cache
    const second = await calculateCorreiosViaMelhorEnvio(
      {
        originCep: DEFAULT_ORIGIN_CEP,
        destinationCep: "01310100",
        contactEmail: "contato@cafezen.com",
        products: [{ id: "c1", weightGrams: 250, priceCents: 5000, quantity: 1 }],
      },
      {
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: { MELHOR_ENVIO_TOKEN: VALID_ME_TOKEN },
        nowMs: 1_060_000,
      }
    );
    expect(second).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Alteração no CEP de origem invalida a chave de cache
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(SAMPLE_MELHOR_ENVIO_RESPONSE), { status: 200 })
    );
    await calculateCorreiosViaMelhorEnvio(
      {
        originCep: "12940000",
        destinationCep: "01310100",
        contactEmail: "contato@cafezen.com",
        products: [{ id: "c1", weightGrams: 250, priceCents: 5000, quantity: 1 }],
      },
      {
        fetchImpl: fetchMock as unknown as typeof fetch,
        env: { MELHOR_ENVIO_TOKEN: VALID_ME_TOKEN },
        nowMs: 1_060_000,
      }
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("expõe defaults de origem Atibaia e contactEmail em SystemSetting e permite atualizar via Admin", async () => {
    mockPrisma.systemSetting.findUnique.mockResolvedValueOnce(null);
    const defaults = await getSystemSettings();
    expect(defaults.shippingOriginCep).toBe(DEFAULT_ORIGIN_CEP);
    expect(defaults.shippingOriginAddress).toBe(DEFAULT_ORIGIN_ADDRESS);
    expect(defaults.contactEmail).toBe(DEFAULT_CONTACT_EMAIL);

    mockPrisma.systemSetting.upsert.mockResolvedValueOnce({
      shippingOriginCep: "12941000",
      shippingOriginAddress: "Av. Lucas Nogueira Garcez, 100 - Atibaia/SP",
      contactEmail: "novo.contato@gmail.com",
      updatedAt: new Date("2026-11-29T23:00:00Z"),
    });

    const updated = await updateSystemSettings({
      shippingOriginCep: "12941000",
      shippingOriginAddress: "Av. Lucas Nogueira Garcez, 100 - Atibaia/SP",
      contactEmail: "novo.contato@gmail.com",
    });

    expect(updated.shippingOriginCep).toBe("12941000");
    expect(updated.contactEmail).toBe("novo.contato@gmail.com");
  });

  it("quoteCorreiosShipping degrada graciosamente quando token ausente ou API falha", async () => {
    mockPrisma.systemSetting.findUnique.mockResolvedValue(null);
    mockPrisma.product.findMany.mockResolvedValue([
      {
        id: "coffee-1",
        weightGrams: 250,
        packageLengthCm: null,
        packageWidthCm: null,
        packageHeightCm: null,
        priceCents: 6000,
      },
    ]);

    const withoutToken = await quoteCorreiosShipping(
      { cep: "01310-100", items: [{ productId: "coffee-1", quantity: 1 }] },
      { env: {} }
    );
    expect(withoutToken.available).toBe(false);
    expect(withoutToken.fallbackReason).toBe("NOT_CONFIGURED");
    expect(withoutToken.originCep).toBe(DEFAULT_ORIGIN_CEP);

    const failingFetch = vi.fn().mockResolvedValue(new Response("Upstream error", { status: 503 }));
    const onError = await quoteCorreiosShipping(
      { cep: "01310-100", items: [{ productId: "coffee-1", quantity: 1 }] },
      {
        fetchImpl: failingFetch as unknown as typeof fetch,
        env: { MELHOR_ENVIO_TOKEN: VALID_ME_TOKEN },
      }
    );
    expect(onError.available).toBe(false);
    expect(onError.fallbackReason).toBe("UNAVAILABLE");
  });

  it("POST /api/shipping/quote valida payload e aplica rate limit", async () => {
    const badRes = await quoteShippingPost(
      new Request("https://cafezen.test/api/shipping/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
        body: JSON.stringify({ cep: "123", items: [] }),
      })
    );
    expect(badRes.status).toBe(400);

    mockPrisma.systemSetting.findUnique.mockResolvedValue(null);
    const okFallbackRes = await quoteShippingPost(
      new Request("https://cafezen.test/api/shipping/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({ cep: "01310-100", items: [{ productId: "c1", quantity: 1 }] }),
      })
    );
    expect(okFallbackRes.status).toBe(200);
    const body = (await okFallbackRes.json()) as { available: boolean; originCep: string };
    expect(body.available).toBe(false);
    expect(body.originCep).toBe(DEFAULT_ORIGIN_CEP);

    // Exerce limite real de 30 req/min no mesmo IP -> 31ª requisição retorna 429
    for (let i = 0; i < 30; i++) {
      await quoteShippingPost(
        new Request("https://cafezen.test/api/shipping/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.99" },
          body: JSON.stringify({ cep: "01310-100", items: [{ productId: "c1", quantity: 1 }] }),
        })
      );
    }
    const throttledRes = await quoteShippingPost(
      new Request("https://cafezen.test/api/shipping/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.99" },
        body: JSON.stringify({ cep: "01310-100", items: [{ productId: "c1", quantity: 1 }] }),
      })
    );
    expect(throttledRes.status).toBe(429);
    expect(throttledRes.headers.get("Retry-After")).toBeTruthy();

    // Erro inesperado de banco -> JSON 500 com NO_STORE_HEADERS
    process.env.MELHOR_ENVIO_TOKEN = VALID_ME_TOKEN;
    mockPrisma.product.findMany.mockRejectedValueOnce(new Error("DB offline"));
    const dbErrRes = await quoteShippingPost(
      new Request("https://cafezen.test/api/shipping/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.100" },
        body: JSON.stringify({ cep: "01310-100", items: [{ productId: "c1", quantity: 1 }] }),
      })
    );
    expect(dbErrRes.status).toBe(500);
    expect(dbErrRes.headers.get("Cache-Control")).toContain("no-store");
  });

  it("createOrder recalcula PAC/SEDEX no servidor, aplica desconto só no subtotal e notifica contactEmail", async () => {
    process.env.MELHOR_ENVIO_TOKEN = VALID_ME_TOKEN;
    process.env.MERCADO_PAGO_ACCESS_TOKEN = VALID_MP_TOKEN;
    process.env.MERCADO_PAGO_WEBHOOK_SECRET = "webhook-secret-cafe-zen-0123456789abcdef";

    mockPrisma.systemSetting.findUnique.mockResolvedValue({
      shippingOriginCep: "12940972",
      shippingOriginAddress: DEFAULT_ORIGIN_ADDRESS,
      contactEmail: "admin.custom@gmail.com",
      updatedAt: new Date(),
    });
    mockPrisma.product.findMany.mockResolvedValue([
      {
        id: "coffee-1",
        name: "Serenidade",
        priceCents: 10000,
        weightGrams: 250,
        packageLengthCm: 12,
        packageWidthCm: 12,
        packageHeightCm: 18,
        stock: 10,
        active: true,
      },
    ]);

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url === MELHOR_ENVIO_CALCULATE_URL) {
        return new Response(JSON.stringify(SAMPLE_MELHOR_ENVIO_RESPONSE), { status: 200 });
      }
      // Mercado Pago Pix
      return new Response(
        JSON.stringify({
          id: 987654321,
          status: "pending",
          point_of_interaction: {
            transaction_data: {
              qr_code: "000201pix",
              qr_code_base64: "YmFzZTY0",
              ticket_url: "https://mp.test/pix",
            },
          },
        }),
        { status: 201 }
      );
    });

    // Sem shippingServiceId quando há opções disponíveis -> 400
    await expect(
      createOrder(
        {
          items: [{ productId: "coffee-1", quantity: 1 }],
          customerName: "Ana Café",
          customerEmail: "ana@cafe.com",
          customerWhatsapp: "11999998888",
          shippingCep: "01310-100",
          shippingAddress: "Av. Paulista, 100",
          shippingNeighborhood: "Bela Vista",
          shippingCity: "São Paulo",
          shippingUf: "SP",
          shippingServiceId: null,
        },
        {
          appBaseUrl: "https://cafezen.test",
          fetchImpl: fetchMock as unknown as typeof fetch,
        }
      )
    ).rejects.toThrow(OrderServiceError);

    // Com PAC (serviceId: 1) + desconto 10% sobre R$100,00 -> subtotal líquido R$90,00 + PAC R$22,10 = R$112,10 (11210 cents)
    mockPrisma.order.create.mockImplementationOnce(async ({ data }) => ({
      id: "ord_123456",
      ...data,
      qrCode: null,
      qrCodeBase64: null,
      ticketUrl: null,
      pixExpiresAt: null,
      paidAt: null,
      createdAt: new Date(),
      items: data.items.create.map((it: Record<string, unknown>, idx: number) => ({
        id: `item_${idx}`,
        ...it,
      })),
    }));
    mockPrisma.order.update.mockImplementationOnce(async ({ data }) => ({
      id: "ord_123456",
      accessToken: "tok_abc",
      status: data.status,
      customerName: "Ana Café",
      customerEmail: "ana@cafe.com",
      customerWhatsapp: "11999998888",
      shippingCep: "01310-100",
      shippingAddress: "Av. Paulista, 100",
      shippingNeighborhood: "Bela Vista",
      shippingCity: "São Paulo",
      shippingUf: "SP",
      subtotalCents: 10000,
      shippingCents: 2210,
      shippingCarrier: "Correios",
      shippingService: "PAC",
      shippingDeliveryDays: 6,
      totalCents: 12210,
      qrCode: data.qrCode,
      qrCodeBase64: data.qrCodeBase64,
      ticketUrl: data.ticketUrl,
      pixExpiresAt: data.pixExpiresAt,
      paidAt: null,
      createdAt: new Date(),
      items: [
        {
          id: "item_0",
          productId: "coffee-1",
          productName: "Serenidade",
          unitPriceCents: 10000,
          quantity: 1,
        },
      ],
    }));

    const order = await createOrder(
      {
        items: [{ productId: "coffee-1", quantity: 1 }],
        customerName: "Ana Café",
        customerEmail: "ana@cafe.com",
        customerWhatsapp: "11999998888",
        shippingCep: "01310-100",
        shippingAddress: "Av. Paulista, 100",
        shippingNeighborhood: "Bela Vista",
        shippingCity: "São Paulo",
        shippingUf: "SP",
        shippingServiceId: CORREIOS_SERVICE_IDS.PAC,
      },
      {
        appBaseUrl: "https://conservasartesanais.com.br",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }
    );

    expect(order.status).toBe("PENDING_PAYMENT");
    expect(order.shippingCents).toBe(2210);
    expect(order.shippingCarrier).toBe("Correios");
    expect(order.shippingService).toBe("PAC");
    expect(order.shippingDeliveryDays).toBe(6);
    expect(order.totalCents).toBe(12210);
    expect(mockMailer.sendAdminOrderNotificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        adminEmailOverride: "admin.custom@gmail.com",
        shippingService: "PAC",
        shippingDeliveryDays: 6,
      })
    );
  });
});
