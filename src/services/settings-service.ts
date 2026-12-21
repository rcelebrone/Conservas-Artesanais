import { prisma } from "@/lib/db";
import {
  DEFAULT_CONTACT_EMAIL,
  DEFAULT_ORIGIN_ADDRESS,
  DEFAULT_ORIGIN_CEP,
} from "@/lib/melhor-envio";
import type { z } from "zod";
import type { systemSettingsUpdateSchema } from "@/lib/validators";

export interface SystemSettingsDTO {
  shippingOriginCep: string;
  shippingOriginAddress: string;
  contactEmail: string;
  updatedAt: string | null;
}

export const DEFAULT_SYSTEM_SETTINGS: Omit<SystemSettingsDTO, "updatedAt"> = {
  shippingOriginCep: DEFAULT_ORIGIN_CEP,
  shippingOriginAddress: DEFAULT_ORIGIN_ADDRESS,
  contactEmail: DEFAULT_CONTACT_EMAIL,
};

export async function getSystemSettings(): Promise<SystemSettingsDTO> {
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { id: "global" },
    });

    if (!row) {
      return {
        ...DEFAULT_SYSTEM_SETTINGS,
        updatedAt: null,
      };
    }

    return {
      shippingOriginCep: row.shippingOriginCep || DEFAULT_ORIGIN_CEP,
      shippingOriginAddress: row.shippingOriginAddress || DEFAULT_ORIGIN_ADDRESS,
      contactEmail: row.contactEmail || DEFAULT_CONTACT_EMAIL,
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch {
    return {
      ...DEFAULT_SYSTEM_SETTINGS,
      updatedAt: null,
    };
  }
}

export async function updateSystemSettings(
  input: z.infer<typeof systemSettingsUpdateSchema>
): Promise<SystemSettingsDTO> {
  const row = await prisma.systemSetting.upsert({
    where: { id: "global" },
    create: {
      id: "global",
      shippingOriginCep: input.shippingOriginCep,
      shippingOriginAddress: input.shippingOriginAddress,
      contactEmail: input.contactEmail,
    },
    update: {
      shippingOriginCep: input.shippingOriginCep,
      shippingOriginAddress: input.shippingOriginAddress,
      contactEmail: input.contactEmail,
    },
  });

  return {
    shippingOriginCep: row.shippingOriginCep,
    shippingOriginAddress: row.shippingOriginAddress,
    contactEmail: row.contactEmail,
    updatedAt: row.updatedAt.toISOString(),
  };
}
