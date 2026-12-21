import { NextResponse } from "next/server";
import { requireSuperAdminSession } from "@/lib/admin-auth";
import {
  NO_STORE_HEADERS,
  assertSameOriginMutation,
  readJsonBodyWithLimit,
  resolveAppPublicBaseUrl,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import { adminUserIdSchema, patchAdminUserSchema } from "@/lib/validators";
import {
  AdminUsersError,
  resetAdminUserPassword,
  setAdminUserActive,
} from "@/services/admin-users-service";

const MAX_BODY_BYTES = 8 * 1024;

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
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

    const { id: rawId } = await context.params;
    const validatedId = adminUserIdSchema.safeParse(rawId);
    if (!validatedId.success) {
      return NextResponse.json(
        { error: validatedId.error.issues[0]?.message ?? "ID de administrador inválido." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const targetId = validatedId.data;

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

    const validated = patchAdminUserSchema.safeParse(parsed.body);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message ?? "Ação administrativa inválida." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (validated.data.action === "set_active") {
      const user = await setAdminUserActive({
        actorId: auth.session.sub,
        targetId,
        active: validated.data.active,
      });

      return NextResponse.json(
        {
          user,
          message: user.active
            ? "Administrador reativado com sucesso."
            : "Administrador desativado e sessões revogadas.",
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const resetRl = checkRateLimit(`admin:users:reset:${targetId}`, 3, 5 * 60_000);
    if (!resetRl.allowed) {
      return NextResponse.json(
        { error: "Muitas redefinições recentes para este administrador. Aguarde alguns minutos." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(resetRl.retryAfterSeconds) },
        }
      );
    }

    const loginUrl = `${resolveAppPublicBaseUrl(request)}/gerenciar-cafeina`;
    const result = await resetAdminUserPassword({
      actorId: auth.session.sub,
      targetId,
      loginUrl,
    });

    return NextResponse.json(
      {
        user: result.user,
        emailDeliverySkipped: result.emailDeliverySkipped,
        message: "Nova senha temporária gerada e enviada por e-mail. Sessões anteriores revogadas.",
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof AdminUsersError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Falha ao atualizar administrador." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
