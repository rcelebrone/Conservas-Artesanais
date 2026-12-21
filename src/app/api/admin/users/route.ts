import { NextResponse } from "next/server";
import { requireSuperAdminSession } from "@/lib/admin-auth";
import {
  NO_STORE_HEADERS,
  assertSameOriginMutation,
  extractTrustedClientIp,
  readJsonBodyWithLimit,
  resolveAppPublicBaseUrl,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import { createAdminUserSchema } from "@/lib/validators";
import {
  AdminUsersError,
  createAdminUser,
  listAdminUsers,
} from "@/services/admin-users-service";

const MAX_BODY_BYTES = 8 * 1024;

export async function GET(request: Request) {
  try {
    const auth = await requireSuperAdminSession();
    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status, headers: NO_STORE_HEADERS }
      );
    }

    const ip = extractTrustedClientIp(request);
    const rl = checkRateLimit(`admin:users:list:${auth.session.sub}:${ip}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Muitas requisições. Aguarde alguns instantes." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) },
        }
      );
    }

    const users = await listAdminUsers();
    return NextResponse.json(
      { users, currentAdminId: auth.session.sub },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Falha ao carregar administradores." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  const originError = assertSameOriginMutation(request);
  if (originError) return originError;

  try {
    const auth = await requireSuperAdminSession();
    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status, headers: NO_STORE_HEADERS }
      );
    }

    const actorRl = checkRateLimit(`admin:users:mutate:${auth.session.sub}`, 15, 5 * 60_000);
    if (!actorRl.allowed) {
      return NextResponse.json(
        { error: "Muitas operações administrativas em sequência. Aguarde alguns minutos." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(actorRl.retryAfterSeconds) },
        }
      );
    }

    const parsed = await readJsonBodyWithLimit(request, MAX_BODY_BYTES, {
      requireJsonContentType: true,
    });
    if (!parsed.ok) return parsed.response;

    const validated = createAdminUserSchema.safeParse(parsed.body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Dados inválidos para cadastro." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const targetRl = checkRateLimit(
      `admin:users:mail:${validated.data.email}`,
      3,
      5 * 60_000
    );
    if (!targetRl.allowed) {
      return NextResponse.json(
        { error: "Muitos envios recentes para este e-mail. Aguarde alguns minutos." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(targetRl.retryAfterSeconds) },
        }
      );
    }

    const loginUrl = `${resolveAppPublicBaseUrl(request)}/gerenciar-cafeina`;
    const result = await createAdminUser({
      email: validated.data.email,
      name: validated.data.name,
      loginUrl,
    });

    return NextResponse.json(
      {
        user: result.user,
        emailDeliverySkipped: result.emailDeliverySkipped,
        message: "Administrador cadastrado e senha temporária enviada por e-mail.",
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof AdminUsersError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Falha ao cadastrar administrador." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
