import crypto from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import {
  ADMIN_PLACEHOLDER_PREFIXES,
  MIN_ADMIN_SECRET_LENGTH,
  isPlaceholderSecret,
} from "@/lib/env-placeholders.mjs";

export const ADMIN_SESSION_COOKIE_NAME = "cafezen_admin_session";
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 horas
export const ADMIN_OTP_TTL_MS = 60 * 1000; // 1 minuto exato
export const ADMIN_OTP_MAX_ATTEMPTS = 5;

export interface AdminSessionPayload {
  sub: string;
  email: string;
  sv: number;
  exp: number;
}

export interface AuthenticatedAdminSession extends AdminSessionPayload {
  name: string | null;
  isSuperAdmin: boolean;
}

export type SuperAdminSessionResult =
  | { ok: true; session: AuthenticatedAdminSession }
  | { ok: false; status: 401 | 403; error: string };

export function getAdminSessionSecret(
  env: Record<string, string | undefined> = process.env
): string | null {
  const secret = (env.ADMIN_SESSION_SECRET ?? "").trim();
  if (!secret || secret.length < MIN_ADMIN_SECRET_LENGTH) {
    return null;
  }
  if (isPlaceholderSecret(secret, ADMIN_PLACEHOLDER_PREFIXES)) {
    return null;
  }
  return secret;
}

export function generateNumericOtpCode(): string {
  return String(crypto.randomInt(100_000, 1_000_000));
}

export function generateChallengeToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashOtpCode(code: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`otp:${code.trim()}`)
    .digest("hex");
}

export function verifyOtpHash(code: string, storedHash: string, secret: string): boolean {
  if (!/^\d{6}$/.test(code.trim()) || !/^[0-9a-f]{64}$/i.test(storedHash)) {
    return false;
  }
  const computedHex = hashOtpCode(code, secret);
  const a = Buffer.from(computedHex, "hex");
  const b = Buffer.from(storedHash.toLowerCase(), "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signAdminSessionToken(
  payload: Omit<AdminSessionPayload, "exp">,
  secret: string,
  nowMs: number = Date.now()
): string {
  const fullPayload: AdminSessionPayload = {
    sub: payload.sub,
    email: payload.email,
    sv: payload.sv,
    exp: Math.floor(nowMs / 1000) + ADMIN_SESSION_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifyAdminSessionToken(
  token: string | null | undefined,
  secret: string,
  nowMs: number = Date.now()
): AdminSessionPayload | null {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  const a = Buffer.from(expectedSig, "utf8");
  const b = Buffer.from(providedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as Partial<AdminSessionPayload>;
    if (
      typeof parsed.sub !== "string" ||
      typeof parsed.email !== "string" ||
      typeof parsed.sv !== "number" ||
      !Number.isInteger(parsed.sv) ||
      parsed.sv < 1 ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(nowMs / 1000)) {
      return null;
    }
    return {
      sub: parsed.sub,
      email: parsed.email,
      sv: parsed.sv,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export async function getAdminSession(): Promise<AuthenticatedAdminSession | null> {
  const secret = getAdminSessionSecret();
  if (!secret) return null;
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  const payload = verifyAdminSessionToken(token, secret);
  if (!payload) return null;

  const admin = await prisma.adminUser.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      email: true,
      name: true,
      active: true,
      isSuperAdmin: true,
      sessionVersion: true,
    },
  });

  if (!admin || !admin.active || admin.sessionVersion !== payload.sv) {
    return null;
  }

  return {
    sub: admin.id,
    email: admin.email,
    name: admin.name,
    isSuperAdmin: admin.isSuperAdmin,
    sv: admin.sessionVersion,
    exp: payload.exp,
  };
}

export async function requireSuperAdminSession(): Promise<SuperAdminSessionResult> {
  const session = await getAdminSession();
  if (!session) {
    return { ok: false, status: 401, error: "Não autorizado." };
  }
  if (!session.isSuperAdmin) {
    return {
      ok: false,
      status: 403,
      error: "Acesso restrito ao administrador principal.",
    };
  }
  return { ok: true, session };
}
