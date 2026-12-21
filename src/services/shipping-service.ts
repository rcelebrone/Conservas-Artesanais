import { prisma } from "@/lib/db";
import { BRAZILIAN_UFS } from "@/lib/format";
import { sanitizeProviderLogText } from "@/lib/http";
import {
  calculateCorreiosViaMelhorEnvio,
  isMelhorEnvioConfigured,
  normalizeCepDigits,
  type CorreiosQuoteOption,
} from "@/lib/melhor-envio";
import { getSystemSettings } from "@/services/settings-service";

export interface ShippingRateDTO {
  uf: string;
  label: string;
  priceCents: number;
  active: boolean;
}

export type ShippingQuoteOptionDTO = CorreiosQuoteOption;

export interface ShippingQuoteResultDTO {
  originCep: string;
  destinationCep: string;
  available: boolean;
  fallbackReason?: "NOT_CONFIGURED" | "INVALID_ITEMS" | "UNAVAILABLE";
  options: ShippingQuoteOptionDTO[];
}

export async function getActiveShippingRateByUf(
  rawUf: string
): Promise<ShippingRateDTO | null> {
  const uf = rawUf.trim().toUpperCase();
  if (!uf) return null;

  const rate = await prisma.shippingRate.findUnique({
    where: { uf },
  });

  if (!rate || !rate.active) {
    return null;
  }

  return {
    uf: rate.uf,
    label: rate.label,
    priceCents: rate.priceCents,
    active: rate.active,
  };
}

export async function listAllShippingRates(): Promise<ShippingRateDTO[]> {
  const configured = await prisma.shippingRate.findMany({
    orderBy: { uf: "asc" },
  });
  const byUf = new Map(configured.map((row) => [row.uf, row]));

  return BRAZILIAN_UFS.map(({ uf, label }) => {
    const found = byUf.get(uf);
    return {
      uf,
      label,
      priceCents: found?.priceCents ?? 0,
      active: found?.active ?? false,
    };
  });
}

export async function upsertShippingRates(
  rates: Array<{ uf: string; priceCents: number; active: boolean }>
): Promise<ShippingRateDTO[]> {
  const labelMap = new Map<string, string>(BRAZILIAN_UFS.map((u) => [u.uf, u.label]));

  await prisma.$transaction(
    rates.map((rate) => {
      const uf = rate.uf.trim().toUpperCase();
      const label = labelMap.get(uf) ?? uf;
      return prisma.shippingRate.upsert({
        where: { uf },
        update: {
          priceCents: rate.priceCents,
          active: rate.active,
          label,
        },
        create: {
          uf,
          label,
          priceCents: rate.priceCents,
          active: rate.active,
        },
      });
    })
  );

  return listAllShippingRates();
}

export async function quoteCorreiosShipping(
  input: {
    cep: string;
    items: Array<{ productId: string; quantity: number }>;
  },
  options: {
    fetchImpl?: typeof fetch;
    env?: Record<string, string | undefined>;
    nowMs?: number;
  } = {}
): Promise<ShippingQuoteResultDTO> {
  const destinationCep = normalizeCepDigits(input.cep);
  const settings = await getSystemSettings();
  const originCep = normalizeCepDigits(settings.shippingOriginCep);

  if (destinationCep.length !== 8 || input.items.length === 0) {
    return {
      originCep,
      destinationCep,
      available: false,
      fallbackReason: "INVALID_ITEMS",
      options: [],
    };
  }

  if (!isMelhorEnvioConfigured(options.env)) {
    return {
      originCep,
      destinationCep,
      available: false,
      fallbackReason: "NOT_CONFIGURED",
      options: [],
    };
  }

  const mergedQuantities = new Map<string, number>();
  for (const item of input.items) {
    mergedQuantities.set(
      item.productId,
      (mergedQuantities.get(item.productId) ?? 0) + item.quantity
    );
  }

  const productIds = Array.from(mergedQuantities.keys());
  const dbProducts = await prisma.product.findMany({
    where: { id: { in: productIds }, active: true },
    select: {
      id: true,
      weightGrams: true,
      packageLengthCm: true,
      packageWidthCm: true,
      packageHeightCm: true,
      priceCents: true,
    },
  });

  if (dbProducts.length !== productIds.length) {
    return {
      originCep,
      destinationCep,
      available: false,
      fallbackReason: "INVALID_ITEMS",
      options: [],
    };
  }

  try {
    const products = dbProducts.map((product) => ({
      id: product.id,
      weightGrams: product.weightGrams,
      lengthCm: product.packageLengthCm,
      widthCm: product.packageWidthCm,
      heightCm: product.packageHeightCm,
      priceCents: product.priceCents,
      quantity: mergedQuantities.get(product.id) ?? 1,
    }));

    const quoteOptions = await calculateCorreiosViaMelhorEnvio(
      {
        originCep,
        destinationCep,
        contactEmail: settings.contactEmail,
        products,
      },
      options
    );

    if (quoteOptions.length === 0) {
      return {
        originCep,
        destinationCep,
        available: false,
        fallbackReason: "UNAVAILABLE",
        options: [],
      };
    }

    return {
      originCep,
      destinationCep,
      available: true,
      options: quoteOptions,
    };
  } catch (err) {
    console.warn(
      "[shipping-service] Fallback para cotação manual após erro no Melhor Envio:",
      sanitizeProviderLogText(err instanceof Error ? err.message : "erro")
    );
    return {
      originCep,
      destinationCep,
      available: false,
      fallbackReason: "UNAVAILABLE",
      options: [],
    };
  }
}
