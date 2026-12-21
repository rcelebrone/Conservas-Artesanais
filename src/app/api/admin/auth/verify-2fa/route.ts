import { NextResponse } from "next/server";
import { adminVerify2faSchema } from "@/lib/validators";
import { AdminAuthError, verifyAdmin2FA } from "@/services/admin-auth-service";
import {
  ADMIN_SESSION_COOKIE_NAME,
  ADMIN_SESSION_TTL_SECONDS,
} from "@/lib/admin-auth";
import {
  NO_STORE_HEADERS,
  extractTrustedClientIp,
  readJsonBodyWithLimit,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_BODY_BYTES = 8 * 1024;

export async function POST(request: Request) {
  const ip = extractTrustedClientIp(request);
  const rl = checkRateLimit(`admin:2fa:${ip}`, 12, 5 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de verificação. Aguarde alguns minutos." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) },
      }
    );
  }

  const parsed = await readJsonBodyWithLimit(request, MAX_BODY_BYTES, {
    requireJsonContentType: true,
  });
  if (!parsed.ok) return parsed.response;

  const validated = adminVerify2faSchema.safeParse(parsed.body);
  if (!validated.success) {
    return NextResponse.json(
      { error: validated.error.issues[0]?.message ?? "Dados de verificação inválidos." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await verifyAdmin2FA(validated.data);
    const response = NextResponse.json(
      { authenticated: true, admin: result.admin },
      { status: 200, headers: NO_STORE_HEADERS }
    );

    response.cookies.set({
      name: ADMIN_SESSION_COOKIE_NAME,
      value: result.sessionToken,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: ADMIN_SESSION_TTL_SECONDS,
    });

    return response;
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Falha ao validar código 2FA." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
