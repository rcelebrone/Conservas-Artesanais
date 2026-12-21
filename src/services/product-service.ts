import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "@/lib/db";
import type { productInputSchema, productUpdateSchema } from "@/lib/validators";

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface PublicIngredient {
  id: string;
  name: string;
  slug: string;
  count?: number;
}

export interface PublicProductDTO {
  id: string;
  name: string;
  slug: string;
  description: string;
  shelfLifeDays: number;
  batchNumber: string;
  weightGrams: number;
  packageLengthCm: number | null;
  packageWidthCm: number | null;
  packageHeightCm: number | null;
  priceCents: number;
  stock: number;
  imageUrl: string;
  active: boolean;
  ingredients: PublicIngredient[];
  createdAt: string;
}

type ProductWithIngredients = Prisma.ProductGetPayload<{
  include: {
    ingredients: {
      include: {
        ingredient: true;
      };
    };
  };
}>;

function mapProductToDto(product: ProductWithIngredients): PublicProductDTO {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    shelfLifeDays: product.shelfLifeDays,
    batchNumber: product.batchNumber,
    weightGrams: product.weightGrams,
    packageLengthCm: product.packageLengthCm,
    packageWidthCm: product.packageWidthCm,
    packageHeightCm: product.packageHeightCm,
    priceCents: product.priceCents,
    stock: product.stock,
    imageUrl: product.imageUrl,
    active: product.active,
    ingredients: product.ingredients
      .map((item) => ({
        id: item.ingredient.id,
        name: item.ingredient.name,
        slug: item.ingredient.slug,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    createdAt: product.createdAt.toISOString(),
  };
}

async function generateUniqueProductSlug(baseName: string, excludeId?: string): Promise<string> {
  const baseSlug = slugify(baseName) || "conserva-artesanal";
  let candidate = baseSlug;
  let counter = 2;

  while (true) {
    const existing = await prisma.product.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing || existing.id === excludeId) {
      return candidate;
    }
    candidate = `${baseSlug}-${counter}`;
    counter += 1;
  }
}

async function resolveIngredientIds(
  tx: Prisma.TransactionClient,
  rawNames: string[]
): Promise<string[]> {
  const uniqueBySlug = new Map<string, string>();
  for (const raw of rawNames) {
    const cleanName = raw.trim();
    const slug = slugify(cleanName);
    if (!cleanName || !slug) continue;
    if (!uniqueBySlug.has(slug)) {
      uniqueBySlug.set(slug, cleanName);
    }
  }

  const ids: string[] = [];
  for (const [slug, name] of uniqueBySlug.entries()) {
    const existing = await tx.ingredient.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (existing) {
      ids.push(existing.id);
    } else {
      const created = await tx.ingredient.create({
        data: { name, slug },
        select: { id: true },
      });
      ids.push(created.id);
    }
  }

  return ids;
}

export async function listActiveIngredients(): Promise<PublicIngredient[]> {
  const ingredients = await prisma.ingredient.findMany({
    where: {
      products: {
        some: {
          product: { active: true },
        },
      },
    },
    include: {
      _count: {
        select: {
          products: {
            where: {
              product: { active: true },
            },
          },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  return ingredients.map((ing) => ({
    id: ing.id,
    name: ing.name,
    slug: ing.slug,
    count: ing._count.products,
  }));
}

export async function listPublicProducts(options: {
  ingredientSlug?: string | null;
  cursor?: string | null;
  limit?: number;
}): Promise<{ items: PublicProductDTO[]; nextCursor: string | null }> {
  const take = Math.max(1, Math.min(options.limit ?? 12, 30));
  const ingredientSlug = options.ingredientSlug?.trim() || null;

  const where: Prisma.ProductWhereInput = {
    active: true,
    ...(ingredientSlug
      ? {
          ingredients: {
            some: {
              ingredient: { slug: ingredientSlug },
            },
          },
        }
      : {}),
  };

  const rows = await prisma.product.findMany({
    where,
    include: {
      ingredients: {
        include: { ingredient: true },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
    ...(options.cursor
      ? {
          cursor: { id: options.cursor },
          skip: 1,
        }
      : {}),
  });

  const hasMore = rows.length > take;
  const pageRows = hasMore ? rows.slice(0, take) : rows;
  const nextCursor = hasMore ? pageRows[pageRows.length - 1]?.id ?? null : null;

  return {
    items: pageRows.map(mapProductToDto),
    nextCursor,
  };
}

export async function getPublicProductBySlug(slug: string): Promise<PublicProductDTO | null> {
  const row = await prisma.product.findFirst({
    where: { slug: slug.trim(), active: true },
    include: {
      ingredients: {
        include: { ingredient: true },
      },
    },
  });

  if (!row) return null;
  return mapProductToDto(row);
}

export async function listAdminProducts(): Promise<PublicProductDTO[]> {
  const rows = await prisma.product.findMany({
    include: {
      ingredients: {
        include: { ingredient: true },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  return rows.map(mapProductToDto);
}

export async function createAdminProduct(
  input: z.infer<typeof productInputSchema>
): Promise<PublicProductDTO> {
  const slug = await generateUniqueProductSlug(input.name);

  const created = await prisma.$transaction(async (tx) => {
    const ingredientIds = await resolveIngredientIds(tx, input.ingredients);
    return tx.product.create({
      data: {
        name: input.name,
        slug,
        description: input.description,
        shelfLifeDays: input.shelfLifeDays,
        batchNumber: input.batchNumber,
        weightGrams: input.weightGrams,
        packageLengthCm: input.packageLengthCm ?? null,
        packageWidthCm: input.packageWidthCm ?? null,
        packageHeightCm: input.packageHeightCm ?? null,
        priceCents: input.priceCents,
        stock: input.stock,
        imageUrl: input.imageUrl,
        active: input.active,
        ingredients: {
          create: ingredientIds.map((ingredientId) => ({ ingredientId })),
        },
      },
      include: {
        ingredients: {
          include: { ingredient: true },
        },
      },
    });
  });

  return mapProductToDto(created);
}

export async function updateAdminProduct(
  id: string,
  input: z.infer<typeof productUpdateSchema>
): Promise<PublicProductDTO | null> {
  const existing = await prisma.product.findUnique({ where: { id } });
  if (!existing) return null;

  const nextSlug =
    input.name && input.name !== existing.name
      ? await generateUniqueProductSlug(input.name, id)
      : existing.slug;

  const updated = await prisma.$transaction(async (tx) => {
    let ingredientOps: Prisma.ProductIngredientUpdateManyWithoutProductNestedInput | undefined;
    if (input.ingredients) {
      const ingredientIds = await resolveIngredientIds(tx, input.ingredients);
      ingredientOps = {
        deleteMany: {},
        create: ingredientIds.map((ingredientId) => ({ ingredientId })),
      };
    }

    return tx.product.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name, slug: nextSlug } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.shelfLifeDays !== undefined ? { shelfLifeDays: input.shelfLifeDays } : {}),
        ...(input.batchNumber !== undefined ? { batchNumber: input.batchNumber } : {}),
        ...(input.weightGrams !== undefined ? { weightGrams: input.weightGrams } : {}),
        ...(input.packageLengthCm !== undefined ? { packageLengthCm: input.packageLengthCm } : {}),
        ...(input.packageWidthCm !== undefined ? { packageWidthCm: input.packageWidthCm } : {}),
        ...(input.packageHeightCm !== undefined ? { packageHeightCm: input.packageHeightCm } : {}),
        ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
        ...(input.stock !== undefined ? { stock: input.stock } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(ingredientOps ? { ingredients: ingredientOps } : {}),
      },
      include: {
        ingredients: {
          include: { ingredient: true },
        },
      },
    });
  });

  return mapProductToDto(updated);
}

export async function deleteAdminProduct(
  id: string
): Promise<{ deleted: boolean; deactivated?: boolean }> {
  const existing = await prisma.product.findUnique({
    where: { id },
    include: { _count: { select: { orderItems: true } } },
  });
  if (!existing) {
    return { deleted: false };
  }

  if (existing._count.orderItems > 0) {
    await prisma.product.update({
      where: { id },
      data: { active: false },
    });
    return { deleted: true, deactivated: true };
  }

  await prisma.product.delete({ where: { id } });
  return { deleted: true, deactivated: false };
}
