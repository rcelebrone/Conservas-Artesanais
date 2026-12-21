import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { generateTemporaryPassword, hashPassword } from "@/lib/password";
import { sendAdminTemporaryPasswordEmail } from "@/lib/mailer";
import { sanitizeProviderLogText } from "@/lib/http";

export interface AdminUserSummary {
  id: string;
  email: string;
  name: string | null;
  active: boolean;
  isSuperAdmin: boolean;
  createdAt: string;
  updatedAt: string;
}

const ADMIN_USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  name: true,
  active: true,
  isSuperAdmin: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedAdminUser = {
  id: string;
  email: string;
  name: string | null;
  active: boolean;
  isSuperAdmin: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toSummary(row: SelectedAdminUser): AdminUserSummary {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    active: row.active,
    isSuperAdmin: row.isSuperAdmin,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class AdminUsersError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "AdminUsersError";
  }
}

export async function listAdminUsers(): Promise<AdminUserSummary[]> {
  const rows = await prisma.adminUser.findMany({
    select: ADMIN_USER_PUBLIC_SELECT,
    orderBy: [{ isSuperAdmin: "desc" }, { createdAt: "asc" }],
  });
  return rows.map(toSummary);
}

export async function createAdminUser(params: {
  email: string;
  name?: string | null;
  loginUrl: string;
}): Promise<{ user: AdminUserSummary; emailDeliverySkipped: boolean }> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedName = params.name?.trim() ? params.name.trim() : null;
  const temporaryPassword = generateTemporaryPassword(16);
  const passwordHash = hashPassword(temporaryPassword);

  try {
    return await prisma.$transaction(
      async (tx) => {
        const existing = await tx.adminUser.findUnique({
          where: { email: normalizedEmail },
          select: { id: true },
        });
        if (existing) {
          throw new AdminUsersError(
            409,
            "Já existe um administrador cadastrado com este e-mail."
          );
        }

        const created = await tx.adminUser.create({
          data: {
            email: normalizedEmail,
            name: normalizedName,
            passwordHash,
            active: true,
            isSuperAdmin: false,
            sessionVersion: 1,
          },
          select: ADMIN_USER_PUBLIC_SELECT,
        });

        let emailResult: { sent: boolean; skipped?: boolean };
        try {
          emailResult = await sendAdminTemporaryPasswordEmail({
            to: created.email,
            name: created.name,
            temporaryPassword,
            mode: "created",
            loginUrl: params.loginUrl,
          });
        } catch (mailErr) {
          console.error(
            "[admin-users] Falha ao enviar e-mail de boas-vindas:",
            sanitizeProviderLogText(mailErr instanceof Error ? mailErr.message : "erro")
          );
          throw new AdminUsersError(
            502,
            "Não foi possível enviar o e-mail com a senha temporária. Nenhum administrador foi criado."
          );
        }

        return {
          user: toSummary(created),
          emailDeliverySkipped: Boolean(emailResult.skipped),
        };
      },
      { timeout: 15_000 }
    );
  } catch (err) {
    if (err instanceof AdminUsersError) throw err;
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      throw new AdminUsersError(
        409,
        "Já existe um administrador cadastrado com este e-mail."
      );
    }
    throw err;
  }
}

export async function setAdminUserActive(params: {
  actorId: string;
  targetId: string;
  active: boolean;
  nowMs?: number;
}): Promise<AdminUserSummary> {
  if (params.targetId === params.actorId) {
    throw new AdminUsersError(
      400,
      "Você não pode alterar o status da sua própria conta."
    );
  }

  const now = new Date(params.nowMs ?? Date.now());

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-users-mutation'))`;

    const target = await tx.adminUser.findUnique({
      where: { id: params.targetId },
      select: ADMIN_USER_PUBLIC_SELECT,
    });

    if (!target) {
      throw new AdminUsersError(404, "Administrador não encontrado.");
    }

    if (target.isSuperAdmin) {
      throw new AdminUsersError(
        400,
        "Não é permitido alterar o status do administrador principal."
      );
    }

    if (!params.active) {
      const remainingSuperAdmins = await tx.adminUser.count({
        where: {
          active: true,
          isSuperAdmin: true,
          id: { not: params.targetId },
        },
      });
      if (remainingSuperAdmins < 1) {
        throw new AdminUsersError(
          400,
          "É obrigatório manter ao menos um administrador principal ativo."
        );
      }
    }

    const updated = await tx.adminUser.update({
      where: { id: params.targetId },
      data: {
        active: params.active,
        ...(!params.active ? { sessionVersion: { increment: 1 } } : {}),
      },
      select: ADMIN_USER_PUBLIC_SELECT,
    });

    if (!params.active) {
      await tx.adminOtpCode.updateMany({
        where: { adminUserId: params.targetId, usedAt: null },
        data: { usedAt: now },
      });
    }

    return toSummary(updated);
  });
}

export async function resetAdminUserPassword(params: {
  actorId: string;
  targetId: string;
  loginUrl: string;
  nowMs?: number;
}): Promise<{ user: AdminUserSummary; emailDeliverySkipped: boolean }> {
  if (params.targetId === params.actorId) {
    throw new AdminUsersError(
      400,
      "Não é permitido redefinir a senha da própria conta por este módulo."
    );
  }

  const temporaryPassword = generateTemporaryPassword(16);
  const passwordHash = hashPassword(temporaryPassword);
  const now = new Date(params.nowMs ?? Date.now());

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-users-mutation'))`;

      const target = await tx.adminUser.findUnique({
        where: { id: params.targetId },
        select: ADMIN_USER_PUBLIC_SELECT,
      });

      if (!target) {
        throw new AdminUsersError(404, "Administrador não encontrado.");
      }

      if (target.isSuperAdmin) {
        throw new AdminUsersError(
          400,
          "Não é permitido redefinir a senha do administrador principal por este módulo."
        );
      }

      const updated = await tx.adminUser.update({
        where: { id: params.targetId },
        data: {
          passwordHash,
          sessionVersion: { increment: 1 },
        },
        select: ADMIN_USER_PUBLIC_SELECT,
      });

      await tx.adminOtpCode.updateMany({
        where: { adminUserId: params.targetId, usedAt: null },
        data: { usedAt: now },
      });

      let emailResult: { sent: boolean; skipped?: boolean };
      try {
        emailResult = await sendAdminTemporaryPasswordEmail({
          to: updated.email,
          name: updated.name,
          temporaryPassword,
          mode: "reset",
          loginUrl: params.loginUrl,
        });
      } catch (mailErr) {
        console.error(
          "[admin-users] Falha ao enviar e-mail de redefinição de senha:",
          sanitizeProviderLogText(mailErr instanceof Error ? mailErr.message : "erro")
        );
        throw new AdminUsersError(
          502,
          "Não foi possível enviar o e-mail com a nova senha temporária. A senha anterior foi mantida."
        );
      }

      return {
        user: toSummary(updated),
        emailDeliverySkipped: Boolean(emailResult.skipped),
      };
    },
    { timeout: 15_000 }
  );
}
