import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { NO_STORE_HEADERS } from "@/lib/http";

export async function GET() {
  try {
    const session = await getAdminSession();
    if (!session) {
      return NextResponse.json(
        { authenticated: false },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        authenticated: true,
        admin: {
          id: session.sub,
          email: session.email,
          name: session.name,
          isSuperAdmin: session.isSuperAdmin,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Falha ao verificar sessão administrativa." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
