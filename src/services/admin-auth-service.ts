import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import {
  ADMIN_OTP_MAX_ATTEMPTS,
  ADMIN_OTP_TTL_MS,
  generateChallengeToken,
  generateNumericOtpCode,
  getAdminSessionSecret,
  hashOtpCode,
  signAdminSessionToken,
  verifyOtpHash,
} from "@/lib/admin-auth";
import { sendAdminOtpEmail } from "@/lib/mailer";

const DUMMY_SCRYPT_HASH =
  "scrypt$00112233445566778899aabbccddeeff$" +
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" +
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

export class AdminAuthError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "AdminAuthError";
  }
}

export async function startAdminLoginWith2FA(params: {
  email: string;
  password: string;
  nowMs?: number;
}): Promise<{ challengeToken: string; expiresAt: string; maskedEmail: string }> {
  const secret = getAdminSessionSecret();
  if (!secret) {
    throw new AdminAuthError(
      503,
      "Serviço de autenticação administrativa não configurado."
    );
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const admin = await prisma.adminUser.findUnique({
    where: { email: normalizedEmail },
  });

  // Executa scrypt em tempo constante mesmo quando o e-mail não existe (anti-enumeração)
  const passwordValid = verifyPassword(
    params.password,
    admin?.passwordHash ?? DUMMY_SCRYPT_HASH
  );

  if (!admin || !passwordValid || !admin.active) {
    throw new AdminAuthError(401, "Credenciais inválidas.");
  }

  const nowMs = params.nowMs ?? Date.now();
  const expiresAt = new Date(nowMs + ADMIN_OTP_TTL_MS);
  const code = generateNumericOtpCode();
  const challengeToken = generateChallengeToken();
  const codeHash = hashOtpCode(code, secret);

  // Invalida códigos anteriores não utilizados deste admin
  await prisma.adminOtpCode.updateMany({
    where: { adminUserId: admin.id, usedAt: null },
    data: { usedAt: new Date(nowMs) },
  });

  await prisma.adminOtpCode.create({
    data: {
      adminUserId: admin.id,
      challengeToken,
      codeHash,
      expiresAt,
    },
  });

  await sendAdminOtpEmail(admin.email, code);

  const [localPart, domain = ""] = admin.email.split("@");
  const maskedEmail = `${localPart.slice(0, 2)}***@${domain}`;

  return {
    challengeToken,
    expiresAt: expiresAt.toISOString(),
    maskedEmail,
  };
}

export async function verifyAdmin2FA(params: {
  challengeToken: string;
  code: string;
  nowMs?: number;
}): Promise<{
  sessionToken: string;
  admin: { id: string; email: string; name: string | null; isSuperAdmin: boolean };
}> {
  const secret = getAdminSessionSecret();
  if (!secret) {
    throw new AdminAuthError(
      503,
      "Serviço de autenticação administrativa não configurado."
    );
  }

  const nowMs = params.nowMs ?? Date.now();
  const otpRecord = await prisma.adminOtpCode.findUnique({
    where: { challengeToken: params.challengeToken.trim() },
    include: { adminUser: true },
  });

  if (!otpRecord || otpRecord.usedAt !== null || !otpRecord.adminUser.active) {
    throw new AdminAuthError(401, "Código 2FA inválido ou já utilizado.");
  }

  if (otpRecord.expiresAt.getTime() <= nowMs) {
    await prisma.adminOtpCode.update({
      where: { id: otpRecord.id },
      data: { usedAt: new Date(nowMs) },
    });
    throw new AdminAuthError(401, "Código 2FA expirado (validade de 1 minuto). Faça login novamente.");
  }

  if (otpRecord.attempts >= ADMIN_OTP_MAX_ATTEMPTS) {
    throw new AdminAuthError(429, "Limite de tentativas excedido. Faça login novamente.");
  }

  const isValid = verifyOtpHash(params.code, otpRecord.codeHash, secret);
  if (!isValid) {
    const inc = await prisma.adminOtpCode.updateMany({
      where: {
        id: otpRecord.id,
        usedAt: null,
        attempts: { lt: ADMIN_OTP_MAX_ATTEMPTS },
        expiresAt: { gt: new Date(nowMs) },
      },
      data: { attempts: { increment: 1 } },
    });
    if (inc.count === 0) {
      throw new AdminAuthError(429, "Limite de tentativas excedido ou código expirado.");
    }
    throw new AdminAuthError(401, "Código 2FA incorreto.");
  }

  const verifiedAdmin = await prisma.$transaction(async (tx) => {
    const consumed = await tx.adminOtpCode.updateMany({
      where: {
        id: otpRecord.id,
        usedAt: null,
        attempts: { lt: ADMIN_OTP_MAX_ATTEMPTS },
        expiresAt: { gt: new Date(nowMs) },
      },
      data: { usedAt: new Date(nowMs) },
    });

    if (consumed.count !== 1) {
      throw new AdminAuthError(401, "Código 2FA inválido, expirado ou já utilizado.");
    }

    const freshAdmin = await tx.adminUser.findUnique({
      where: { id: otpRecord.adminUserId },
      select: {
        id: true,
        email: true,
        name: true,
        active: true,
        isSuperAdmin: true,
        sessionVersion: true,
      },
    });

    if (!freshAdmin || !freshAdmin.active) {
      throw new AdminAuthError(401, "Código 2FA inválido ou já utilizado.");
    }

    return freshAdmin;
  });

  const sessionToken = signAdminSessionToken(
    {
      sub: verifiedAdmin.id,
      email: verifiedAdmin.email,
      sv: verifiedAdmin.sessionVersion,
    },
    secret,
    nowMs
  );

  return {
    sessionToken,
    admin: {
      id: verifiedAdmin.id,
      email: verifiedAdmin.email,
      name: verifiedAdmin.name,
      isSuperAdmin: verifiedAdmin.isSuperAdmin,
    },
  };
}
