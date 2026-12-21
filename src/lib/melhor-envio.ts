import { ADMIN_PLACEHOLDER_PREFIXES, isPlaceholderSecret } from "@/lib/env-placeholders.mjs";
import { sanitizeHeaderValue, sanitizeProviderLogText } from "@/lib/http";

export const MELHOR_ENVIO_CALCULATE_URL =
  "https://melhorenvio.com.br/api/v2/me/shipment/calculate";

export const DEFAULT_ORIGIN_CEP = "12940972";
export const DEFAULT_ORIGIN_ADDRESS =
  "R. João Pires, 39 - Centro, Atibaia - SP, 12940-972";
export const DEFAULT_CONTACT_EMAIL = "contato@conservasartesanais.com.br";

export const CORREIOS_SERVICE_IDS = {
  PAC: 1,
  SEDEX: 2,
} as const;

export type CorreiosServiceId =
  (typeof CORREIOS_SERVICE_IDS)[keyof typeof CORREIOS_SERVICE_IDS];

export const DEFAULT_PRODUCT_DIMENSIONS_CM = {
  length: 12,
  width: 12,
  height: 15,
} as const;

export const DEFAULT_PACKAGE_TARE_GRAMS = 80;

const REQUEST_TIMEOUT_MS = 8_000;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos
const MAX_CACHE_ENTRIES = 500;

export interface MelhorEnvioProductInput {
  id: string;
  weightGrams: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  priceCents: number;
  quantity: number;
}

export interface CorreiosQuoteOption {
  serviceId: CorreiosServiceId;
  carrier: "Correios";
  serviceName: string;
  priceCents: number;
  deliveryDays: number;
  deliveryRange: { min: number; max: number } | null;
}

interface MelhorEnvioRawService {
  id?: unknown;
  name?: unknown;
  price?: unknown;
  custom_price?: unknown;
  delivery_time?: unknown;
  custom_delivery_time?: unknown;
  delivery_range?: { min?: unknown; max?: unknown } | null;
  custom_delivery_range?: { min?: unknown; max?: unknown } | null;
  error?: unknown;
}

interface CacheEntry {
  expiresAt: number;
  options: CorreiosQuoteOption[];
}

const quoteCache = new Map<string, CacheEntry>();

export function clearMelhorEnvioCache(): void {
  quoteCache.clear();
}

export function normalizeCepDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 8);
}

export function getMelhorEnvioToken(
  env: Record<string, string | undefined> = process.env
): string {
  return (env.MELHOR_ENVIO_TOKEN ?? "").trim();
}

export function isMelhorEnvioConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const token = getMelhorEnvioToken(env);
  if (!token) return false;
  if (isPlaceholderSecret(token, ADMIN_PLACEHOLDER_PREFIXES)) return false;
  return true;
}

function parsePriceToCents(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw * 100);
  }
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(",", ".");
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.round(parsed * 100);
  }
  return null;
}

function parsePositiveInt(raw: unknown): number | null {
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.trunc(num);
}

function parseDeliveryRange(
  raw: { min?: unknown; max?: unknown } | null | undefined
): { min: number; max: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const min = parsePositiveInt(raw.min);
  const max = parsePositiveInt(raw.max);
  if (min === null || max === null) return null;
  return { min, max: Math.max(min, max) };
}

function buildCacheKey(params: {
  originCep: string;
  destinationCep: string;
  products: MelhorEnvioProductInput[];
}): string {
  const normalizedProducts = [...params.products]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(
      (p) =>
        `${p.id}:${p.quantity}:${p.weightGrams}:${p.lengthCm ?? ""}:${p.widthCm ?? ""}:${p.heightCm ?? ""}:${p.priceCents}`
    )
    .join("|");
  return `${params.originCep}->${params.destinationCep}::${normalizedProducts}`;
}

export function buildMelhorEnvioPayload(params: {
  originCep: string;
  destinationCep: string;
  products: MelhorEnvioProductInput[];
}) {
  return {
    from: { postal_code: normalizeCepDigits(params.originCep) || DEFAULT_ORIGIN_CEP },
    to: { postal_code: normalizeCepDigits(params.destinationCep) },
    products: params.products.map((product) => {
      const unitWeightKg = Number(
        ((Math.max(1, product.weightGrams) + DEFAULT_PACKAGE_TARE_GRAMS) / 1000).toFixed(3)
      );
      return {
        id: product.id,
        width: product.widthCm ?? DEFAULT_PRODUCT_DIMENSIONS_CM.width,
        height: product.heightCm ?? DEFAULT_PRODUCT_DIMENSIONS_CM.height,
        length: product.lengthCm ?? DEFAULT_PRODUCT_DIMENSIONS_CM.length,
        weight: unitWeightKg,
        insurance_value: Number((Math.max(0, product.priceCents) / 100).toFixed(2)),
        quantity: product.quantity,
      };
    }),
    options: {
      receipt: false,
      own_hand: false,
    },
    services: `${CORREIOS_SERVICE_IDS.PAC},${CORREIOS_SERVICE_IDS.SEDEX}`,
  };
}

export function parseMelhorEnvioResponse(raw: unknown): CorreiosQuoteOption[] {
  if (!Array.isArray(raw)) return [];

  const options: CorreiosQuoteOption[] = [];

  for (const item of raw as MelhorEnvioRawService[]) {
    if (!item || typeof item !== "object") continue;

    const id = parsePositiveInt(item.id);
    if (id !== CORREIOS_SERVICE_IDS.PAC && id !== CORREIOS_SERVICE_IDS.SEDEX) {
      continue;
    }

    if (item.error !== undefined && item.error !== null && String(item.error).trim() !== "") {
      continue;
    }

    const priceCents =
      parsePriceToCents(item.custom_price) ?? parsePriceToCents(item.price);
    if (priceCents === null || priceCents <= 0) {
      continue;
    }

    const deliveryDays =
      parsePositiveInt(item.custom_delivery_time) ??
      parsePositiveInt(item.delivery_time);
    if (deliveryDays === null) {
      continue;
    }

    const deliveryRange =
      parseDeliveryRange(item.custom_delivery_range) ??
      parseDeliveryRange(item.delivery_range);

    const rawName = typeof item.name === "string" ? item.name.trim() : "";
    const serviceName =
      rawName || (id === CORREIOS_SERVICE_IDS.PAC ? "PAC" : "SEDEX");

    options.push({
      serviceId: id,
      carrier: "Correios",
      serviceName,
      priceCents,
      deliveryDays,
      deliveryRange,
    });
  }

  return options.sort((a, b) => a.priceCents - b.priceCents);
}

export async function calculateCorreiosViaMelhorEnvio(
  params: {
    originCep: string;
    destinationCep: string;
    contactEmail: string;
    products: MelhorEnvioProductInput[];
  },
  options: {
    fetchImpl?: typeof fetch;
    env?: Record<string, string | undefined>;
    nowMs?: number;
  } = {}
): Promise<CorreiosQuoteOption[]> {
  const env = options.env ?? process.env;
  if (!isMelhorEnvioConfigured(env)) {
    throw new Error("MELHOR_ENVIO_TOKEN não configurado.");
  }

  const originCep = normalizeCepDigits(params.originCep) || DEFAULT_ORIGIN_CEP;
  const destinationCep = normalizeCepDigits(params.destinationCep);
  if (destinationCep.length !== 8) {
    throw new Error("CEP de destino inválido.");
  }

  const nowMs = options.nowMs ?? Date.now();
  const cacheKey = buildCacheKey({
    originCep,
    destinationCep,
    products: params.products,
  });

  const cached = quoteCache.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return cached.options;
  }

  const token = getMelhorEnvioToken(env);
  const safeEmail = sanitizeHeaderValue(params.contactEmail) || DEFAULT_CONTACT_EMAIL;
  const payload = buildMelhorEnvioPayload({
    originCep,
    destinationCep,
    products: params.products,
  });

  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(MELHOR_ENVIO_CALCULATE_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": `Conservas Artesanais (${safeEmail})`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    const rawBody = await response.text().catch(() => "");
    throw new Error(
      `Melhor Envio retornou HTTP ${response.status}: ${sanitizeProviderLogText(rawBody)}`
    );
  }

  const data: unknown = await response.json();
  const parsedOptions = parseMelhorEnvioResponse(data);

  if (parsedOptions.length > 0) {
    if (quoteCache.size >= MAX_CACHE_ENTRIES && !quoteCache.has(cacheKey)) {
      const oldestKey = quoteCache.keys().next().value;
      if (oldestKey) quoteCache.delete(oldestKey);
    }
    quoteCache.set(cacheKey, {
      expiresAt: nowMs + CACHE_TTL_MS,
      options: parsedOptions,
    });
  }

  return parsedOptions;
}
