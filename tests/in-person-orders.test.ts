import { describe, it, expect, vi, beforeEach } from "vitest";
import { createInPersonOrderSchema, orderIdSchema } from "@/lib/validators";

const mockPrisma = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $executeRaw: vi.fn(),
  product: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
  },
  order: {
    create: vi.fn(),
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  coffeeReview: {
    findMany: vi.fn(),
  },
}));

const mockSendCustomerInPersonPurchaseEmail = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ sent: true })
);
const mockSendAdminOrderNotificationEmail = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined)
);
const mockSendCustomerShippingReadyEmail = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined)
);
const mockGetSystemSettings = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    repurchaseWindowDays: 45,
    pointsComment: 1,
    pointsImage: 2,
    pointsVideo: 3,
    contentApprovalThresholdPct: 70,
    discountTiers: [{ min_points: 1, discount_pct: 5 }],
    maxPointsPerCoffee: 6,
    shippingOriginCep: "12940972",
    shippingOriginAddress: "R. João Pires, 39 - Centro, Atibaia - SP",
    contactEmail: "contato@cafezen.com",
  })
);

vi.mock("@/lib/db", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/mailer", () => ({
  sendAdminOrderNotificationEmail: mockSendAdminOrderNotificationEmail,
  sendCustomerShippingReadyEmail: mockSendCustomerShippingReadyEmail,
  sendCustomerInPersonPurchaseEmail: mockSendCustomerInPersonPurchaseEmail,
}));
vi.mock("@/services/settings-service", () => ({
  getSystemSettings: mockGetSystemSettings,
}));

import {
  IN_PERSON_PROVIDER,
  OrderServiceError,
  completeOrderInPersonByAdmin,
  createInPersonOrder,
} from "@/services/order-service";

const SAMPLE_COFFEE_A = {
  id: "cof_1",
  name: "Catuaí Amarelo",
  priceCents: 6500,
  stock: 10,
  active: true,
};

const SAMPLE_COFFEE_B = {
  id: "cof_2",
  name: "Bourbon Rosa (Lote Antigo)",
  priceCents: 8000,
  stock: 0,
  active: false,
};

describe("Validators de Venda Presencial", () => {
  it("valida createInPersonOrderSchema e normaliza e-mail", () => {
    const parsed = createInPersonOrderSchema.safeParse({
      customerEmail: "  Cliente@Exemplo.COM  ",
      customerName: "  Ana Paula ",
      items: [{ productId: "cof_1", quantity: 2 }],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.customerEmail).toBe("cliente@exemplo.com");
      expect(parsed.data.customerName).toBe("Ana Paula");
      expect(parsed.data.items).toEqual([{ productId: "cof_1", quantity: 2 }]);
    }
  });

  it("rejeita campos extras (.strict), itens vazios e caracteres de controle no nome", () => {
    expect(
      createInPersonOrderSchema.safeParse({
        customerEmail: "a@b.com",
        items: [{ productId: "cof_1", quantity: 1 }],
        extraField: true,
      }).success
    ).toBe(false);

    expect(
      createInPersonOrderSchema.safeParse({
        customerEmail: "a@b.com",
        items: [],
      }).success
    ).toBe(false);

    expect(
      createInPersonOrderSchema.safeParse({
        customerEmail: "a@b.com",
        customerName: "Nome\r\nInjetado",
        items: [{ productId: "cof_1", quantity: 1 }],
      }).success
    ).toBe(false);
  });

  it("valida orderIdSchema corretamente", () => {
    expect(orderIdSchema.safeParse("ord_abc-123").success).toBe(true);
    expect(orderIdSchema.safeParse("").success).toBe(false);
    expect(orderIdSchema.safeParse("../bad").success).toBe(false);
  });
});

describe("Serviço de Venda Presencial (order-service)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendCustomerInPersonPurchaseEmail.mockResolvedValue({ sent: true });
  });

  it("cria venda presencial (PAID, IN_PERSON), mescla itens, não altera estoque e envia e-mail só ao cliente", async () => {
    mockPrisma.product.findMany.mockResolvedValue([SAMPLE_COFFEE_A, SAMPLE_COFFEE_B]);
    mockPrisma.order.create.mockImplementation(async ({ data }) => ({
      id: "ord_manual_1",
      ...data,
      createdAt: new Date("2026-12-17T12:00:00.000Z"),
      items: data.items.create.map(
        (item: { productId: string; productName: string; unitPriceCents: number; quantity: number }, i: number) => ({
          id: `item_${i}`,
          orderId: "ord_manual_1",
          ...item,
        })
      ),
    }));

    const result = await createInPersonOrder(
      {
        customerEmail: "  Maria@Cafe.com ",
        customerName: null,
        items: [
          { productId: "cof_1", quantity: 1 },
          { productId: "cof_1", quantity: 2 },
          { productId: "cof_2", quantity: 1 },
        ],
      },
      { appBaseUrl: "https://cafezen.rcelebrone.com" }
    );

    expect(result.emailSent).toBe(true);
    expect(result.order.status).toBe("PAID");
    expect(result.order.provider).toBe(IN_PERSON_PROVIDER);
    expect(result.order.customerEmail).toBe("maria@cafe.com");
    expect(result.order.customerName).toBe("Cliente Presencial");
    expect(result.order.shippingCents).toBe(0);
    expect(result.order.subtotalCents).toBe(6500 * 3 + 8000);
    expect(result.order.totalCents).toBe(6500 * 3 + 8000);
    expect(result.order.paidAt).toBeTruthy();
    expect(result.order.items).toHaveLength(2);

    // Estoque nunca é alterado
    expect(mockPrisma.product.updateMany).not.toHaveBeenCalled();

    // E-mail enviado apenas ao cliente (nunca ao admin)
    expect(mockSendCustomerInPersonPurchaseEmail).toHaveBeenCalledTimes(1);
    expect(mockSendCustomerInPersonPurchaseEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        customerEmail: "maria@cafe.com",
        replyToEmail: "contato@cafezen.com",
        storeUrl: "https://cafezen.rcelebrone.com/",
      })
    );
    expect(mockSendAdminOrderNotificationEmail).not.toHaveBeenCalled();
  });

  it("usa fallback 'Cliente Presencial' quando nome não é informado e e-mail não tem conta User", async () => {
    mockPrisma.product.findMany.mockResolvedValue([SAMPLE_COFFEE_A]);
    mockPrisma.order.create.mockImplementation(async ({ data }) => ({
      id: "ord_manual_2",
      ...data,
      createdAt: new Date("2026-12-17T12:00:00.000Z"),
      items: data.items.create.map(
        (item: { productId: string; productName: string; unitPriceCents: number; quantity: number }, i: number) => ({
          id: `item_${i}`,
          orderId: "ord_manual_2",
          ...item,
        })
      ),
    }));
    mockSendCustomerInPersonPurchaseEmail.mockResolvedValue({ sent: false });

    const result = await createInPersonOrder(
      {
        customerEmail: "novo@cliente.com",
        customerName: null,
        items: [{ productId: "cof_1", quantity: 1 }],
      },
      { appBaseUrl: "https://cafezen.rcelebrone.com" }
    );

    expect(result.order.customerName).toBe("Cliente Presencial");
    expect(result.emailSent).toBe(false);
  });

  it("lança OrderServiceError 400 se algum café não existir", async () => {
    mockPrisma.product.findMany.mockResolvedValue([]);

    await expect(
      createInPersonOrder(
        {
          customerEmail: "a@b.com",
          customerName: "João",
          items: [{ productId: "cof_inexistente", quantity: 1 }],
        },
        { appBaseUrl: "https://cafezen.rcelebrone.com" }
      )
    ).rejects.toMatchObject({
      name: "OrderServiceError",
      statusCode: 400,
    });
  });

  it("conclui pedido aberto presencialmente com advisory lock, zerando frete e Pix sem mexer no estoque", async () => {
    const existingOrder = {
      id: "ord_open_1",
      accessToken: "tok_1",
      status: "PENDING_PAYMENT",
      provider: "MERCADO_PAGO",
      customerName: "Carlos",
      customerEmail: "carlos@cafe.com",
      customerWhatsapp: "11999998888",
      shippingCep: "12940000",
      shippingAddress: "Rua A, 10",
      shippingNeighborhood: "Centro",
      shippingCity: "Atibaia",
      shippingUf: "SP",
      subtotalCents: 10000,
      discountPct: 10,
      discountCents: 1000,
      shippingCents: 2500,
      shippingCarrier: "Correios",
      shippingService: "PAC",
      shippingDeliveryDays: 5,
      totalCents: 11500,
      qrCode: "000201...",
      qrCodeBase64: "abc",
      ticketUrl: "https://mp.com/ticket",
      pixExpiresAt: new Date("2026-12-17T14:00:00.000Z"),
      paidAt: null,
      createdAt: new Date("2026-12-17T10:00:00.000Z"),
      items: [
        {
          id: "it_1",
          orderId: "ord_open_1",
          productId: "cof_1",
          productName: "Catuaí Amarelo",
          unitPriceCents: 10000,
          quantity: 1,
        },
      ],
    };

    const txMock = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      order: {
        findUnique: vi.fn().mockResolvedValue(existingOrder),
        update: vi.fn().mockImplementation(async ({ data }) => ({
          ...existingOrder,
          ...data,
        })),
      },
    };
    mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof txMock) => Promise<unknown>) =>
      cb(txMock)
    );

    const result = await completeOrderInPersonByAdmin("ord_open_1", {
      appBaseUrl: "https://cafezen.rcelebrone.com",
    });

    expect(txMock.$executeRaw).toHaveBeenCalledTimes(1);
    expect(result.order.status).toBe("PAID");
    expect(result.order.provider).toBe(IN_PERSON_PROVIDER);
    expect(result.order.shippingCents).toBe(0);
    expect(result.order.totalCents).toBe(10000);
    expect(result.order.qrCode).toBeNull();
    expect(result.order.ticketUrl).toBeNull();
    expect(result.emailSent).toBe(true);
    expect(mockPrisma.product.updateMany).not.toHaveBeenCalled();
    expect(mockSendCustomerInPersonPurchaseEmail).toHaveBeenCalledTimes(1);
    expect(mockSendAdminOrderNotificationEmail).not.toHaveBeenCalled();
  });

  it("rejeita conclusão presencial com 404 (inexistente) e 409 (PAID ou CANCELLED)", async () => {
    const makeTx = (orderRow: unknown) => ({
      $executeRaw: vi.fn().mockResolvedValue(1),
      order: {
        findUnique: vi.fn().mockResolvedValue(orderRow),
        update: vi.fn(),
      },
    });

    mockPrisma.$transaction.mockImplementationOnce(async (cb) => cb(makeTx(null)));
    await expect(
      completeOrderInPersonByAdmin("ord_missing", { appBaseUrl: "https://cafezen.rcelebrone.com" })
    ).rejects.toBeInstanceOf(OrderServiceError);

    mockPrisma.$transaction.mockImplementationOnce(async (cb) =>
      cb(makeTx({ id: "ord_paid", status: "PAID", items: [] }))
    );
    await expect(
      completeOrderInPersonByAdmin("ord_paid", { appBaseUrl: "https://cafezen.rcelebrone.com" })
    ).rejects.toMatchObject({ statusCode: 409 });

    mockPrisma.$transaction.mockImplementationOnce(async (cb) =>
      cb(makeTx({ id: "ord_cancelled", status: "CANCELLED", items: [] }))
    );
    await expect(
      completeOrderInPersonByAdmin("ord_cancelled", { appBaseUrl: "https://cafezen.rcelebrone.com" })
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
