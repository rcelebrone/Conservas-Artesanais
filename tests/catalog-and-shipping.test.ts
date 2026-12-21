import { describe, it, expect, vi, beforeEach } from "vitest";

const mockPrisma = vi.hoisted(() => ({
  ingredient: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  product: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  shippingRate: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    upsert: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: mockPrisma }));

import {
  listActiveIngredients,
  listPublicProducts,
  getPublicProductBySlug,
  listAdminProducts,
  createAdminProduct,
  updateAdminProduct,
  deleteAdminProduct,
} from "@/services/product-service";
import { GET as getProductsRoute } from "@/app/api/products/route";
import { GET as getShippingRoute } from "@/app/api/shipping/route";
import {
  getActiveShippingRateByUf,
  listAllShippingRates,
  upsertShippingRates,
} from "@/services/shipping-service";
import { isSafeImageUrl, productInputSchema } from "@/lib/validators";

const SAMPLE_DB_PRODUCT = {
  id: "prod_1",
  name: "Pimenta Biquinho no Azeite",
  slug: "pimenta-biquinho-no-azeite",
  description: "Pimentas selecionadas curtidas em azeite extra virgem e ervas.",
  shelfLifeDays: 180,
  batchNumber: "001",
  weightGrams: 350,
  packageLengthCm: 12,
  packageWidthCm: 12,
  packageHeightCm: 15,
  priceCents: 3200,
  stock: 15,
  imageUrl: "/images/logo.png",
  active: true,
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  ingredients: [
    {
      productId: "prod_1",
      ingredientId: "ing_1",
      ingredient: { id: "ing_1", name: "Pimenta Biquinho", slug: "pimenta-biquinho" },
    },
    {
      productId: "prod_1",
      ingredientId: "ing_2",
      ingredient: { id: "ing_2", name: "Azeite Extra Virgem", slug: "azeite-extra-virgem" },
    },
  ],
};

describe("Catálogo de Conservas, Ingredientes e Frete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("valida schema de produto com validade em dias, lote e ingredientes", () => {
    const valid = productInputSchema.safeParse({
      name: "Alho Confitado",
      description: "Alho roxo selecionado cozido lentamente no azeite.",
      shelfLifeDays: 120,
      batchNumber: "2026-01",
      weightGrams: 300,
      priceCents: 2990,
      stock: 8,
      imageUrl: "/images/logo.png",
      ingredients: ["Alho", "Azeite Extra Virgem"],
    });
    expect(valid.success).toBe(true);

    const invalid = productInputSchema.safeParse({
      name: "A",
      description: "Curto",
      shelfLifeDays: 0,
      batchNumber: "",
      priceCents: 50,
      imageUrl: "javascript:alert(1)",
      ingredients: [],
    });
    expect(invalid.success).toBe(false);

    expect(isSafeImageUrl("")).toBe(false);
    expect(isSafeImageUrl("/images/../secret.png")).toBe(false);
    expect(isSafeImageUrl("https://cdn.conservasartesanais.com.br/pote.jpg")).toBe(true);
    expect(isSafeImageUrl("http://insecure.test/pote.jpg")).toBe(false);
    expect(isSafeImageUrl("not-a-url")).toBe(false);
  });

  it("lista ingredientes ativos e filtra produtos públicos com paginação", async () => {
    mockPrisma.ingredient.findMany.mockResolvedValue([
      {
        id: "ing_1",
        name: "Pimenta Biquinho",
        slug: "pimenta-biquinho",
        _count: { products: 2 },
      },
    ]);
    const ingredients = await listActiveIngredients();
    expect(ingredients).toEqual([
      { id: "ing_1", name: "Pimenta Biquinho", slug: "pimenta-biquinho", count: 2 },
    ]);

    mockPrisma.product.findMany.mockResolvedValue([SAMPLE_DB_PRODUCT, { ...SAMPLE_DB_PRODUCT, id: "prod_2" }]);
    const page = await listPublicProducts({ ingredientSlug: "pimenta-biquinho", cursor: "prod_0", limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0].batchNumber).toBe("001");
    expect(page.items[0].shelfLifeDays).toBe(180);
    expect(page.nextCursor).toBe("prod_1");
  });

  it("retorna detalhe de conserva por slug e responde GET /api/products", async () => {
    mockPrisma.product.findFirst.mockResolvedValue(SAMPLE_DB_PRODUCT);
    const detail = await getPublicProductBySlug("pimenta-biquinho-no-azeite");
    expect(detail?.name).toBe("Pimenta Biquinho no Azeite");

    mockPrisma.product.findFirst.mockResolvedValueOnce(null);
    expect(await getPublicProductBySlug("inexistente")).toBeNull();

    mockPrisma.product.findMany.mockResolvedValueOnce([SAMPLE_DB_PRODUCT]);
    const adminList = await listAdminProducts();
    expect(adminList).toHaveLength(1);

    mockPrisma.product.findMany.mockResolvedValue([SAMPLE_DB_PRODUCT]);
    mockPrisma.ingredient.findMany.mockResolvedValue([]);
    const res = await getProductsRoute(
      new Request(
        "https://conservasartesanais.com.br/api/products?includeIngredients=true&ingredient=pimenta-biquinho&cursor=prod_0&limit=5"
      )
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: unknown[]; ingredients?: unknown[] };
    expect(body.items).toHaveLength(1);
    expect(body.ingredients).toEqual([]);

    const noIncRes = await getProductsRoute(
      new Request("https://conservasartesanais.com.br/api/products?limit=abc")
    );
    expect(noIncRes.status).toBe(200);

    mockPrisma.product.findMany.mockRejectedValueOnce(new Error("db error"));
    const errRes = await getProductsRoute(
      new Request("https://conservasartesanais.com.br/api/products")
    );
    expect(errRes.status).toBe(500);
  });

  it("cria, atualiza e remove/desativa conserva no admin", async () => {
    mockPrisma.product.findUnique.mockResolvedValueOnce(null);
    const txMock = {
      ingredient: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: "ing_existing" }),
        create: vi.fn().mockResolvedValue({ id: "ing_new" }),
      },
      product: {
        create: vi.fn().mockResolvedValue(SAMPLE_DB_PRODUCT),
        update: vi.fn().mockResolvedValue(SAMPLE_DB_PRODUCT),
      },
    };
    mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof txMock) => Promise<unknown>) =>
      cb(txMock)
    );

    const created = await createAdminProduct({
      name: "Pimenta Biquinho no Azeite",
      description: "Pimentas selecionadas curtidas em azeite extra virgem e ervas.",
      shelfLifeDays: 180,
      batchNumber: "001",
      weightGrams: 350,
      packageLengthCm: 12,
      packageWidthCm: 12,
      packageHeightCm: 15,
      priceCents: 3200,
      stock: 15,
      imageUrl: "/images/logo.png",
      active: true,
      ingredients: ["Pimenta Biquinho", "pimenta-biquinho", "Alho", ""],
    });
    expect(created.id).toBe("prod_1");

    mockPrisma.product.findUnique.mockResolvedValueOnce(SAMPLE_DB_PRODUCT);
    mockPrisma.product.findUnique.mockResolvedValueOnce(null);
    const updated = await updateAdminProduct("prod_1", {
      name: "Pimenta Biquinho Premium",
      description: "Nova descrição artesanal",
      shelfLifeDays: 240,
      batchNumber: "002",
      weightGrams: 400,
      packageLengthCm: 13,
      packageWidthCm: 13,
      packageHeightCm: 16,
      priceCents: 3600,
      stock: 20,
      imageUrl: "/images/logo.png",
      active: false,
      ingredients: ["Pimenta Biquinho", "Azeite Extra Virgem"],
    });
    expect(updated?.id).toBe("prod_1");

    mockPrisma.product.findUnique.mockResolvedValueOnce(null);
    expect(await updateAdminProduct("prod_missing", { stock: 1 })).toBeNull();

    mockPrisma.product.findUnique.mockResolvedValueOnce(null);
    expect(await deleteAdminProduct("prod_missing")).toEqual({ deleted: false });

    mockPrisma.product.findUnique.mockResolvedValueOnce({
      ...SAMPLE_DB_PRODUCT,
      _count: { orderItems: 2 },
    });
    const deactivated = await deleteAdminProduct("prod_1");
    expect(deactivated).toEqual({ deleted: true, deactivated: true });

    mockPrisma.product.findUnique.mockResolvedValueOnce({
      ...SAMPLE_DB_PRODUCT,
      _count: { orderItems: 0 },
    });
    const deleted = await deleteAdminProduct("prod_1");
    expect(deleted).toEqual({ deleted: true, deactivated: false });
  });

  it("consulta e atualiza ShippingRate por UF e GET /api/shipping", async () => {
    mockPrisma.shippingRate.findUnique.mockResolvedValue({
      uf: "SP",
      label: "São Paulo",
      priceCents: 1800,
      active: true,
    });
    const rate = await getActiveShippingRateByUf("sp");
    expect(rate?.priceCents).toBe(1800);

    mockPrisma.shippingRate.findMany.mockResolvedValue([
      { uf: "SP", label: "São Paulo", priceCents: 1800, active: true },
    ]);
    const all = await listAllShippingRates();
    expect(all).toHaveLength(27);

    mockPrisma.$transaction.mockResolvedValue([]);
    await upsertShippingRates([{ uf: "SP", priceCents: 1900, active: true }]);

    const res = await getShippingRoute(
      new Request("https://conservasartesanais.com.br/api/shipping?uf=SP")
    );
    expect(res.status).toBe(200);

    mockPrisma.shippingRate.findUnique.mockResolvedValueOnce(null);
    const missingRes = await getShippingRoute(
      new Request("https://conservasartesanais.com.br/api/shipping?uf=AC")
    );
    expect(missingRes.status).toBe(200);

    const invalidRes = await getShippingRoute(
      new Request("https://conservasartesanais.com.br/api/shipping?uf=")
    );
    expect(invalidRes.status).toBe(400);
  });
});
