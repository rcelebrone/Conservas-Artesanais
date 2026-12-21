import crypto from "node:crypto";
import type { OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  createMercadoPagoPixPayment,
  getMercadoPagoAccessToken,
  getMercadoPagoPayment,
  isMercadoPagoConfigured,
} from "@/lib/mercadopago";
import {
  sendAdminOrderNotificationEmail,
  sendCustomerInPersonPurchaseEmail,
  sendCustomerShippingReadyEmail,
} from "@/lib/mailer";
import { parseHttpsPublicOrigin } from "@/lib/http";
import { getSystemSettings } from "@/services/settings-service";
import { quoteCorreiosShipping } from "@/services/shipping-service";
import type { z } from "zod";
import type { createInPersonOrderSchema, createOrderSchema } from "@/lib/validators";

const PIX_TTL_MS = 30 * 60 * 1000; // 30 minutos
export const IN_PERSON_PROVIDER = "IN_PERSON";
const DEFAULT_IN_PERSON_CUSTOMER_NAME = "Cliente Presencial";

export class OrderServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "OrderServiceError";
  }
}

export interface PublicOrderDTO {
  id: string;
  accessToken: string;
  status: OrderStatus;
  provider: string;
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
  shippingCep: string;
  shippingAddress: string;
  shippingNeighborhood: string;
  shippingCity: string;
  shippingUf: string;
  subtotalCents: number;
  shippingCents: number | null;
  shippingCarrier: string | null;
  shippingService: string | null;
  shippingDeliveryDays: number | null;
  totalCents: number | null;
  qrCode: string | null;
  qrCodeBase64: string | null;
  ticketUrl: string | null;
  pixExpiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    unitPriceCents: number;
    quantity: number;
  }>;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function mapOrderToDTO(order: {
  id: string;
  accessToken: string;
  status: OrderStatus;
  provider?: string;
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
  shippingCep: string;
  shippingAddress: string;
  shippingNeighborhood: string;
  shippingCity: string;
  shippingUf: string;
  subtotalCents: number;
  shippingCents: number | null;
  shippingCarrier: string | null;
  shippingService: string | null;
  shippingDeliveryDays: number | null;
  totalCents: number | null;
  qrCode: string | null;
  qrCodeBase64: string | null;
  ticketUrl: string | null;
  pixExpiresAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    unitPriceCents: number;
    quantity: number;
  }>;
}): PublicOrderDTO {
  return {
    id: order.id,
    accessToken: order.accessToken,
    status: order.status,
    provider: order.provider ?? "MERCADO_PAGO",
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    customerWhatsapp: order.customerWhatsapp,
    shippingCep: order.shippingCep,
    shippingAddress: order.shippingAddress,
    shippingNeighborhood: order.shippingNeighborhood,
    shippingCity: order.shippingCity,
    shippingUf: order.shippingUf,
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    shippingCarrier: order.shippingCarrier ?? null,
    shippingService: order.shippingService ?? null,
    shippingDeliveryDays: order.shippingDeliveryDays ?? null,
    totalCents: order.totalCents,
    qrCode: order.qrCode,
    qrCodeBase64: order.qrCodeBase64,
    ticketUrl: order.ticketUrl,
    pixExpiresAt: order.pixExpiresAt?.toISOString() ?? null,
    paidAt: order.paidAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
    items: order.items,
  };
}

function buildCheckoutUrl(baseUrl: string, accessToken: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return `${cleanBase}/?pedido=${encodeURIComponent(accessToken)}`;
}

async function generatePixForOrderRecord(params: {
  orderId: string;
  totalCents: number;
  customerName: string;
  customerEmail: string;
  fetchImpl?: typeof fetch;
}): Promise<PublicOrderDTO> {
  if (!isMercadoPagoConfigured()) {
    throw new OrderServiceError(
      503,
      "Pagamento Pix indisponível no momento (Mercado Pago não configurado)."
    );
  }

  const accessToken = getMercadoPagoAccessToken();
  const idempotencyKey = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + PIX_TTL_MS);
  const publicOrigin = parseHttpsPublicOrigin(process.env.APP_PUBLIC_URL);
  const notificationUrl = publicOrigin
    ? `${publicOrigin}/api/webhooks/mercadopago`
    : undefined;

  const mpResult = await createMercadoPagoPixPayment(
    {
      accessToken,
      amountReais: params.totalCents / 100,
      description: `Conservas Artesanais — Pedido #${params.orderId.slice(-6).toUpperCase()}`,
      externalReference: params.orderId,
      idempotencyKey,
      expiresAt,
      payerEmail: params.customerEmail,
      payerName: params.customerName,
      notificationUrl,
    },
    params.fetchImpl
  );

  const updated = await prisma.order.update({
    where: { id: params.orderId },
    data: {
      status: "PENDING_PAYMENT",
      providerPaymentId: mpResult.id,
      idempotencyKey,
      qrCode: mpResult.qrCode,
      qrCodeBase64: mpResult.qrCodeBase64,
      ticketUrl: mpResult.ticketUrl,
      pixExpiresAt: expiresAt,
    },
    include: { items: true },
  });

  return mapOrderToDTO(updated);
}

export async function createOrder(
  input: z.infer<typeof createOrderSchema>,
  options: {
    appBaseUrl: string;
    fetchImpl?: typeof fetch;
  }
): Promise<PublicOrderDTO> {
  const normalizedCustomerEmail = normalizeEmail(input.customerEmail);
  const mergedQuantities = new Map<string, number>();
  for (const item of input.items) {
    mergedQuantities.set(
      item.productId,
      (mergedQuantities.get(item.productId) ?? 0) + item.quantity
    );
  }

  const productIds = Array.from(mergedQuantities.keys());
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, active: true },
  });

  if (products.length !== productIds.length) {
    throw new OrderServiceError(
      400,
      "Uma ou mais conservas selecionadas não estão mais disponíveis."
    );
  }

  let subtotalCents = 0;
  const orderItemsData: Array<{
    productId: string;
    productName: string;
    unitPriceCents: number;
    quantity: number;
  }> = [];

  for (const product of products) {
    const qty = mergedQuantities.get(product.id) ?? 0;
    if (qty <= 0) continue;
    if (product.stock < qty) {
      throw new OrderServiceError(
        409,
        `Estoque insuficiente para ${product.name} (disponível: ${product.stock}).`
      );
    }
    subtotalCents += product.priceCents * qty;
    orderItemsData.push({
      productId: product.id,
      productName: product.name,
      unitPriceCents: product.priceCents,
      quantity: qty,
    });
  }

  const shippingQuote = await quoteCorreiosShipping(
    { cep: input.shippingCep, items: input.items },
    { fetchImpl: options.fetchImpl }
  );

  let selectedShippingOption:
    | {
        carrier: string;
        serviceName: string;
        priceCents: number;
        deliveryDays: number;
      }
    | null = null;

  if (shippingQuote.available && shippingQuote.options.length > 0) {
    const matched = input.shippingServiceId
      ? shippingQuote.options.find((opt) => opt.serviceId === input.shippingServiceId)
      : undefined;
    if (!matched) {
      throw new OrderServiceError(
        400,
        "Selecione uma opção de envio dos Correios (PAC ou SEDEX)."
      );
    }
    if (!isMercadoPagoConfigured()) {
      throw new OrderServiceError(
        503,
        "Pagamento Pix indisponível no momento (Mercado Pago não configurado)."
      );
    }
    selectedShippingOption = matched;
  }

  const shippingCents = selectedShippingOption ? selectedShippingOption.priceCents : null;
  const totalCents = shippingCents !== null ? subtotalCents + shippingCents : null;

  const accessToken = crypto.randomBytes(32).toString("base64url");

  const created = await prisma.order.create({
    data: {
      accessToken,
      status: selectedShippingOption ? "READY_FOR_PAYMENT" : "AWAITING_SHIPPING",
      customerName: input.customerName,
      customerEmail: normalizedCustomerEmail,
      customerWhatsapp: input.customerWhatsapp,
      shippingCep: input.shippingCep,
      shippingAddress: input.shippingAddress,
      shippingNeighborhood: input.shippingNeighborhood,
      shippingCity: input.shippingCity,
      shippingUf: input.shippingUf,
      subtotalCents,
      shippingCents,
      shippingCarrier: selectedShippingOption?.carrier ?? null,
      shippingService: selectedShippingOption?.serviceName ?? null,
      shippingDeliveryDays: selectedShippingOption?.deliveryDays ?? null,
      totalCents,
      items: {
        create: orderItemsData,
      },
    },
    include: { items: true },
  });

  let finalOrder = mapOrderToDTO(created);

  if (selectedShippingOption && totalCents !== null) {
    finalOrder = await generatePixForOrderRecord({
      orderId: created.id,
      totalCents,
      customerName: created.customerName,
      customerEmail: created.customerEmail,
      fetchImpl: options.fetchImpl,
    });
  }

  const settings = await getSystemSettings();
  await sendAdminOrderNotificationEmail({
    ...finalOrder,
    adminEmailOverride: settings.contactEmail,
    checkoutUrl: buildCheckoutUrl(options.appBaseUrl, finalOrder.accessToken),
  });

  return finalOrder;
}

export async function getOrderByAccessToken(
  accessToken: string
): Promise<PublicOrderDTO | null> {
  const clean = accessToken.trim();
  if (!clean) return null;

  const order = await prisma.order.findUnique({
    where: { accessToken: clean },
    include: { items: true },
  });

  if (!order) return null;
  return mapOrderToDTO(order);
}

export async function generatePixForReadyOrder(
  accessToken: string,
  options: { fetchImpl?: typeof fetch } = {}
): Promise<PublicOrderDTO> {
  const order = await prisma.order.findUnique({
    where: { accessToken: accessToken.trim() },
    include: { items: true },
  });

  if (!order) {
    throw new OrderServiceError(404, "Pedido não encontrado.");
  }

  if (order.status === "PAID") {
    return mapOrderToDTO(order);
  }

  if (order.status === "AWAITING_SHIPPING" || order.totalCents === null) {
    throw new OrderServiceError(
      409,
      "O frete deste pedido ainda está sendo calculado pela nossa equipe."
    );
  }

  if (order.status === "CANCELLED") {
    throw new OrderServiceError(409, "Este pedido foi cancelado.");
  }

  if (
    order.status === "PENDING_PAYMENT" &&
    order.qrCode &&
    order.pixExpiresAt &&
    order.pixExpiresAt.getTime() > Date.now()
  ) {
    return mapOrderToDTO(order);
  }

  return generatePixForOrderRecord({
    orderId: order.id,
    totalCents: order.totalCents,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    fetchImpl: options.fetchImpl,
  });
}

export async function listAdminOrders(): Promise<PublicOrderDTO[]> {
  const orders = await prisma.order.findMany({
    include: { items: true },
    orderBy: [{ createdAt: "desc" }],
    take: 150,
  });

  const sorted = [...orders].sort((a, b) => {
    if (a.status === "AWAITING_SHIPPING" && b.status !== "AWAITING_SHIPPING") return -1;
    if (b.status === "AWAITING_SHIPPING" && a.status !== "AWAITING_SHIPPING") return 1;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  return sorted.map(mapOrderToDTO);
}

export async function setOrderShippingByAdmin(
  orderId: string,
  shippingCents: number,
  options: { appBaseUrl: string }
): Promise<PublicOrderDTO> {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });

  if (!existing) {
    throw new OrderServiceError(404, "Pedido não encontrado.");
  }

  if (existing.status === "PAID" || existing.status === "CANCELLED") {
    throw new OrderServiceError(
      409,
      "Não é possível alterar o frete de um pedido já pago ou cancelado."
    );
  }

  const totalCents = existing.subtotalCents + shippingCents;

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: {
      shippingCents,
      shippingCarrier: null,
      shippingService: null,
      shippingDeliveryDays: null,
      totalCents,
      status: "READY_FOR_PAYMENT",
      providerPaymentId: null,
      idempotencyKey: null,
      qrCode: null,
      qrCodeBase64: null,
      ticketUrl: null,
      pixExpiresAt: null,
    },
    include: { items: true },
  });

  const dto = mapOrderToDTO(updated);
  const settings = await getSystemSettings();

  await sendCustomerShippingReadyEmail({
    ...dto,
    shippingCents,
    totalCents,
    replyToEmail: settings.contactEmail,
    checkoutUrl: buildCheckoutUrl(options.appBaseUrl, dto.accessToken),
  });

  return dto;
}

export async function cancelOrderByAdmin(orderId: string): Promise<PublicOrderDTO> {
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });

  if (!existing) {
    throw new OrderServiceError(404, "Pedido não encontrado.");
  }

  if (existing.status === "PAID") {
    throw new OrderServiceError(409, "Não é possível cancelar um pedido já pago.");
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { status: "CANCELLED" },
    include: { items: true },
  });

  return mapOrderToDTO(updated);
}

function buildStoreUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/`;
}

export interface InPersonOrderResult {
  order: PublicOrderDTO;
  emailSent: boolean;
}

export async function createInPersonOrder(
  input: z.infer<typeof createInPersonOrderSchema>,
  options: { appBaseUrl: string }
): Promise<InPersonOrderResult> {
  const normalizedCustomerEmail = normalizeEmail(input.customerEmail);
  const mergedQuantities = new Map<string, number>();
  for (const item of input.items) {
    mergedQuantities.set(
      item.productId,
      (mergedQuantities.get(item.productId) ?? 0) + item.quantity
    );
  }

  const productIds = Array.from(mergedQuantities.keys());
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
  });

  if (products.length !== productIds.length) {
    throw new OrderServiceError(
      400,
      "Uma ou mais conservas selecionadas não foram encontradas."
    );
  }

  let subtotalCents = 0;
  const orderItemsData: Array<{
    productId: string;
    productName: string;
    unitPriceCents: number;
    quantity: number;
  }> = [];

  for (const product of products) {
    const qty = mergedQuantities.get(product.id) ?? 0;
    if (qty <= 0) continue;
    subtotalCents += product.priceCents * qty;
    orderItemsData.push({
      productId: product.id,
      productName: product.name,
      unitPriceCents: product.priceCents,
      quantity: qty,
    });
  }

  const resolvedCustomerName =
    input.customerName?.trim() || DEFAULT_IN_PERSON_CUSTOMER_NAME;

  const accessToken = crypto.randomBytes(32).toString("base64url");
  const paidAt = new Date();

  const created = await prisma.order.create({
    data: {
      accessToken,
      status: "PAID",
      provider: IN_PERSON_PROVIDER,
      customerName: resolvedCustomerName,
      customerEmail: normalizedCustomerEmail,
      customerWhatsapp: "",
      shippingCep: "",
      shippingAddress: "Entrega Presencial",
      shippingNeighborhood: "",
      shippingCity: "",
      shippingUf: "",
      subtotalCents,
      shippingCents: 0,
      shippingCarrier: null,
      shippingService: "Entrega Presencial",
      shippingDeliveryDays: 0,
      totalCents: subtotalCents,
      paidAt,
      items: {
        create: orderItemsData,
      },
    },
    include: { items: true },
  });

  const dto = mapOrderToDTO(created);
  const settings = await getSystemSettings();
  const mailResult = await sendCustomerInPersonPurchaseEmail({
    id: dto.id,
    customerName: dto.customerName,
    customerEmail: dto.customerEmail,
    subtotalCents: dto.subtotalCents,
    totalCents: dto.totalCents ?? dto.subtotalCents,
    storeUrl: buildStoreUrl(options.appBaseUrl),
    replyToEmail: settings.contactEmail,
    items: dto.items,
  });

  return {
    order: dto,
    emailSent: Boolean(mailResult.sent),
  };
}

export async function completeOrderInPersonByAdmin(
  orderId: string,
  options: { appBaseUrl: string }
): Promise<InPersonOrderResult> {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;

    const fresh = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!fresh) {
      throw new OrderServiceError(404, "Pedido não encontrado.");
    }

    if (fresh.status === "PAID") {
      throw new OrderServiceError(409, "Este pedido já está concluído como pago.");
    }

    if (fresh.status === "CANCELLED") {
      throw new OrderServiceError(
        409,
        "Não é possível concluir presencialmente um pedido cancelado."
      );
    }

    return tx.order.update({
      where: { id: orderId },
      data: {
        status: "PAID",
        provider: IN_PERSON_PROVIDER,
        paidAt: new Date(),
        shippingCents: 0,
        shippingCarrier: null,
        shippingService: "Entrega Presencial",
        shippingDeliveryDays: 0,
        totalCents: fresh.subtotalCents,
        qrCode: null,
        qrCodeBase64: null,
        ticketUrl: null,
        pixExpiresAt: null,
      },
      include: { items: true },
    });
  });

  const dto = mapOrderToDTO(updated);
  const settings = await getSystemSettings();
  const mailResult = await sendCustomerInPersonPurchaseEmail({
    id: dto.id,
    customerName: dto.customerName,
    customerEmail: dto.customerEmail,
    subtotalCents: dto.subtotalCents,
    totalCents: dto.totalCents ?? dto.subtotalCents,
    storeUrl: buildStoreUrl(options.appBaseUrl),
    replyToEmail: settings.contactEmail,
    items: dto.items,
  });

  return {
    order: dto,
    emailSent: Boolean(mailResult.sent),
  };
}

export async function processMercadoPagoPaymentWebhook(
  paymentId: string,
  options: { appBaseUrl: string; fetchImpl?: typeof fetch }
): Promise<{ processed: boolean; status: string }> {
  const accessToken = getMercadoPagoAccessToken();
  if (!accessToken) {
    throw new OrderServiceError(503, "Mercado Pago não configurado.");
  }

  const details = await getMercadoPagoPayment(paymentId, accessToken, options.fetchImpl);

  const order = await prisma.order.findFirst({
    where: {
      OR: [
        { providerPaymentId: details.id },
        ...(details.externalReference ? [{ id: details.externalReference }] : []),
      ],
    },
    include: { items: true },
  });

  if (!order) {
    return { processed: false, status: "ORDER_NOT_FOUND" };
  }

  if (details.status !== "approved") {
    if (details.status === "cancelled" || details.status === "rejected") {
      await prisma.order.updateMany({
        where: { id: order.id, status: "PENDING_PAYMENT" },
        data: { status: "CANCELLED" },
      });
    }
    return { processed: true, status: details.status };
  }

  const expectedCents = order.totalCents ?? -1;
  const paidCents = Math.round(details.transactionAmount * 100);

  if (
    details.paymentMethodId !== "pix" ||
    details.currencyId !== "BRL" ||
    expectedCents <= 0 ||
    paidCents !== expectedCents
  ) {
    return { processed: false, status: "MISMATCH_IGNORED" };
  }

  let transitionedToPaid = false;

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${order.id}`}))`;

    const fresh = await tx.order.findUnique({
      where: { id: order.id },
      include: { items: true },
    });

    if (
      !fresh ||
      (fresh.status !== "PENDING_PAYMENT" && fresh.status !== "READY_FOR_PAYMENT")
    ) {
      return;
    }

    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "PAID",
        paidAt: new Date(),
        providerPaymentId: details.id,
      },
    });

    for (const item of fresh.items) {
      const stockRes = await tx.product.updateMany({
        where: { id: item.productId, stock: { gte: item.quantity } },
        data: { stock: { decrement: item.quantity } },
      });
      if (stockRes.count === 0) {
        console.warn(
          `[order-service] Estoque insuficiente na confirmação Pix do pedido ${order.id} (productId=${item.productId}).`
        );
      }
    }

    transitionedToPaid = true;
  });

  if (transitionedToPaid) {
    const paidOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: { items: true },
    });
    if (paidOrder) {
      const dto = mapOrderToDTO(paidOrder);
      const settings = await getSystemSettings();
      await sendAdminOrderNotificationEmail({
        ...dto,
        adminEmailOverride: settings.contactEmail,
        checkoutUrl: buildCheckoutUrl(options.appBaseUrl, dto.accessToken),
      });
    }
  }

  return { processed: true, status: "approved" };
}
