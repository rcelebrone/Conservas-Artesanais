import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { systemSettingsUpdateSchema } from "@/lib/validators";
import { getSystemSettings, updateSystemSettings } from "@/services/settings-service";
import { NO_STORE_HEADERS, assertSameOriginMutation, readJsonBodyWithLimit } from "@/lib/http";

const MAX_SETTINGS_BODY_BYTES = 16 * 1024;

export async function GET() {
  const admin = await getAdminSession();
  if (!admin) {
    return NextResponse.json(
      { error: "Acesso administrativo não autorizado." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const settings = await getSystemSettings();
    return NextResponse.json({ settings }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar as configurações do sistema." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(request: Request) {
  const originError = assertSameOriginMutation(request);
  if (originError) return originError;

  const admin = await getAdminSession();
  if (!admin) {
    return NextResponse.json(
      { error: "Acesso administrativo não autorizado." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = await readJsonBodyWithLimit(request, MAX_SETTINGS_BODY_BYTES, {
    requireJsonContentType: true,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  const validated = systemSettingsUpdateSchema.safeParse(parsed.body);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0]?.message ?? "Configurações inválidas.";
    return NextResponse.json(
      { error: firstIssue },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const settings = await updateSystemSettings(validated.data);
    return NextResponse.json({ settings }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível salvar as configurações." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
