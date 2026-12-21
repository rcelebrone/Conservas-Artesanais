import { NextResponse } from "next/server";
import { adminLoginSchema } from "@/lib/validators";
import { AdminAuthError, startAdminLoginWith2FA } from "@/services/admin-auth-service";
import {
  NO_STORE_HEADERS,
  extractTrustedClientIp,
  readJsonBodyWithLimit,
  sanitizeProviderLogText,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_BODY_BYTES = 8 * 1024;

export async function POST(request: Request) {
  const ip = extractTrustedClientIp(request);
  const rl = checkRateLimit(`admin:login:${ip}`, 8, 5 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de login. Aguarde alguns minutos." },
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

  const validated = adminLoginSchema.safeParse(parsed.body);
  if (!validated.success) {
    return NextResponse.json(
      { error: "Credenciais inválidas." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await startAdminLoginWith2FA(validated.data);
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    console.error(
      "[admin/auth/login] erro:",
      sanitizeProviderLogText(err instanceof Error ? err.message : "erro")
    );
    return NextResponse.json(
      { error: "Não foi possível enviar o código 2FA." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
