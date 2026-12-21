import { z } from "zod";
import { VALID_UF_SET } from "@/lib/format";

export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/images/")) {
    return !trimmed.includes("..") && !trimmed.includes("\\");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export const productInputSchema = z.object({
  name: z.string().trim().min(2, "Nome da conserva deve ter ao menos 2 caracteres.").max(120),
  description: z.string().trim().min(5, "Informe a descrição da conserva.").max(2000),
  shelfLifeDays: z.coerce
    .number()
    .int("Validade deve ser um número inteiro de dias.")
    .min(1, "Validade mínima é 1 dia.")
    .max(3650, "Validade máxima é 3650 dias."),
  batchNumber: z
    .string()
    .trim()
    .min(1, "Informe o número do lote.")
    .max(40, "Lote deve ter no máximo 40 caracteres."),
  weightGrams: z.coerce.number().int().min(50).max(10_000).default(350),
  packageLengthCm: z.coerce.number().int().min(1).max(100).optional().nullable(),
  packageWidthCm: z.coerce.number().int().min(1).max(100).optional().nullable(),
  packageHeightCm: z.coerce.number().int().min(1).max(100).optional().nullable(),
  priceCents: z.coerce.number().int().min(100, "Preço mínimo é R$ 1,00.").max(1_000_000),
  stock: z.coerce.number().int().min(0).max(100_000).default(0),
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .refine(isSafeImageUrl, "Informe uma URL HTTPS válida ou caminho em /images/."),
  active: z.boolean().default(true),
  ingredients: z
    .array(z.string().trim().min(2).max(60))
    .min(1, "Informe ao menos um ingrediente.")
    .max(20),
});

export const productUpdateSchema = productInputSchema.partial();

export const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        quantity: z.coerce.number().int().min(1).max(50),
      })
    )
    .min(1, "Selecione ao menos uma conserva.")
    .max(30),
  customerName: z.string().trim().min(2, "Informe seu nome completo.").max(120),
  customerEmail: z
    .string()
    .trim()
    .email("Informe um e-mail válido.")
    .max(160)
    .transform((val) => val.toLowerCase()),
  customerWhatsapp: z
    .string()
    .trim()
    .min(10, "Informe um WhatsApp válido com DDD.")
    .max(25)
    .refine((val) => val.replace(/\D/g, "").length >= 10, "WhatsApp deve ter ao menos 10 dígitos."),
  shippingCep: z
    .string()
    .trim()
    .max(20, "CEP inválido.")
    .refine((val) => val.replace(/\D/g, "").length === 8, "CEP deve conter 8 dígitos.")
    .transform((val) => val.replace(/\D/g, "")),
  shippingAddress: z.string().trim().min(4, "Informe o endereço completo.").max(200),
  shippingNeighborhood: z.string().trim().min(2, "Informe o bairro.").max(100),
  shippingCity: z.string().trim().min(2, "Informe a cidade.").max(100),
  shippingUf: z
    .string()
    .trim()
    .toUpperCase()
    .refine((val) => VALID_UF_SET.has(val), "Selecione uma UF brasileira válida."),
  shippingServiceId: z.coerce
    .number()
    .int()
    .refine((val) => val === 1 || val === 2, "Modalidade dos Correios inválida.")
    .optional()
    .nullable(),
});

export const shippingQuoteSchema = z.object({
  cep: z
    .string()
    .trim()
    .max(20, "CEP inválido.")
    .refine((val) => val.replace(/\D/g, "").length === 8, "CEP deve conter 8 dígitos.")
    .transform((val) => val.replace(/\D/g, "")),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1).max(128),
        quantity: z.coerce.number().int().min(1).max(50),
      })
    )
    .min(1, "Selecione ao menos uma conserva.")
    .max(30),
});

export const setOrderShippingSchema = z.object({
  shippingCents: z.coerce.number().int().min(0, "Frete não pode ser negativo.").max(500_000),
});

export const shippingRateUpsertSchema = z.object({
  rates: z
    .array(
      z.object({
        uf: z
          .string()
          .trim()
          .toUpperCase()
          .refine((val) => VALID_UF_SET.has(val), "UF inválida."),
        priceCents: z.coerce.number().int().min(0).max(500_000),
        active: z.boolean(),
      })
    )
    .min(1)
    .max(27),
});

export const adminLoginSchema = z.object({
  email: z.string().trim().email("E-mail inválido.").max(160),
  password: z.string().min(1, "Informe a senha.").max(200),
});

export const adminVerify2faSchema = z.object({
  challengeToken: z.string().trim().min(16).max(200),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Código 2FA deve conter 6 dígitos numéricos."),
});

export const systemSettingsUpdateSchema = z.object({
  shippingOriginCep: z
    .string()
    .trim()
    .max(20, "CEP de origem inválido.")
    .refine((val) => val.replace(/\D/g, "").length === 8, "CEP de origem deve conter 8 dígitos.")
    .transform((val) => val.replace(/\D/g, "")),
  shippingOriginAddress: z
    .string()
    .trim()
    .min(5, "Endereço de postagem deve ter ao menos 5 caracteres.")
    .max(200, "Endereço de postagem deve ter no máximo 200 caracteres."),
  contactEmail: z
    .string()
    .trim()
    .email("Informe um e-mail de contato válido.")
    .max(160)
    .transform((val) => val.toLowerCase()),
});

const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;

export const createAdminUserSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email("Informe um e-mail válido.")
      .max(160, "E-mail deve ter no máximo 160 caracteres.")
      .transform((val) => val.toLowerCase()),
    name: z
      .string()
      .trim()
      .max(120, "Nome deve ter no máximo 120 caracteres.")
      .refine((val) => !CONTROL_CHARS_REGEX.test(val), "Nome contém caracteres inválidos.")
      .optional()
      .nullable()
      .transform((val) => (val && val.length > 0 ? val : null)),
  })
  .strict();

export const adminUserIdSchema = z
  .string()
  .trim()
  .min(1, "ID de administrador obrigatório.")
  .max(64, "ID de administrador inválido.")
  .regex(/^[a-zA-Z0-9_-]+$/, "ID de administrador inválido.");

export const patchAdminUserSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("set_active"),
      active: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reset_password"),
    })
    .strict(),
]);

export const orderIdSchema = z
  .string()
  .trim()
  .min(1, "ID do pedido obrigatório.")
  .max(64, "ID do pedido inválido.")
  .regex(/^[a-zA-Z0-9_-]+$/, "ID do pedido inválido.");

export const createInPersonOrderSchema = z
  .object({
    customerEmail: z
      .string()
      .trim()
      .email("Informe um e-mail válido.")
      .max(160, "E-mail deve ter no máximo 160 caracteres.")
      .transform((val) => val.toLowerCase()),
    customerName: z
      .string()
      .trim()
      .max(120, "Nome deve ter no máximo 120 caracteres.")
      .refine((val) => !CONTROL_CHARS_REGEX.test(val), "Nome contém caracteres inválidos.")
      .optional()
      .nullable()
      .transform((val) => (val && val.length > 0 ? val : null)),
    items: z
      .array(
        z
          .object({
            productId: z
              .string()
              .trim()
              .min(1, "Selecione uma conserva.")
              .max(64, "ID de conserva inválido.")
              .regex(/^[a-zA-Z0-9_-]+$/, "ID de conserva inválido."),
            quantity: z.coerce
              .number()
              .int("Quantidade deve ser um número inteiro.")
              .min(1, "Quantidade mínima é 1.")
              .max(50, "Quantidade máxima por item é 50."),
          })
          .strict()
      )
      .min(1, "Selecione ao menos uma conserva.")
      .max(30, "Máximo de 30 itens por pedido."),
  })
  .strict();
