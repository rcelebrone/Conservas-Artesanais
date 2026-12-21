import { NextResponse } from "next/server";

export const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" } as const;

export interface ReadJsonBodyOptions {
  requireJsonContentType?: boolean;
  parseErrorBody?: unknown;
}

export type ReadJsonBodyResult =
  | { ok: true; body: unknown }
  | { ok: false; response: NextResponse };

export function parseHttpsPublicOrigin(
  rawUrl: string | null | undefined
): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;

  return parsed.origin;
}

export function resolveAppPublicBaseUrl(
  request?: Request,
  env: Record<string, string | undefined> = process.env
): string {
  const configured = parseHttpsPublicOrigin(env.APP_PUBLIC_URL);
  if (configured) return configured;

  if (request) {
    try {
      const parsed = new URL(request.url);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // ignore invalid request url
    }
  }

  return "http://localhost:3000";
}

export function extractTrustedClientIp(request: Request): string {
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;

  return "unknown";
}

export async function readJsonBodyWithLimit(
  request: Request,
  maxBytes: number,
  options: ReadJsonBodyOptions = {}
): Promise<ReadJsonBodyResult> {
  if (options.requireJsonContentType) {
    const rawContentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    const mediaType = rawContentType.split(";")[0]?.trim() ?? "";
    if (mediaType !== "application/json") {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Content-Type deve ser application/json." },
          { status: 415, headers: NO_STORE_HEADERS }
        ),
      };
    }
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Payload muito grande." },
        { status: 413, headers: NO_STORE_HEADERS }
      ),
    };
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Payload muito grande." },
        { status: 413, headers: NO_STORE_HEADERS }
      ),
    };
  }

  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        options.parseErrorBody ?? { error: "Requisição JSON inválida." },
        { status: 400, headers: NO_STORE_HEADERS }
      ),
    };
  }
}

export function sanitizeProviderLogText(input: string, maxLength = 240): string {
  return input
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/scrypt\$[0-9a-f]+\$[0-9a-f]+/gi, "[REDACTED_HASH]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/Bearer\s+\S+/gi, "Bearer ***")
    .replace(/access_token=[^\s&"']+/gi, "access_token=[REDACTED_TOKEN]")
    .replace(/(?:APP_USR|TEST)-[A-Za-z0-9-]+/g, "[REDACTED_TOKEN]")
    .trim()
    .slice(0, maxLength);
}

export function assertSameOriginMutation(
  request: Request,
  env: Record<string, string | undefined> = process.env
): NextResponse | null {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return NextResponse.json(
      { error: "Origem de requisição não autorizada." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (!originHeader) {
    return null;
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin;
  } catch {
    return NextResponse.json(
      { error: "Cabeçalho Origin inválido." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const allowedOrigins = new Set<string>();
  const configuredPublicOrigin = parseHttpsPublicOrigin(env.APP_PUBLIC_URL);
  if (configuredPublicOrigin) {
    allowedOrigins.add(configuredPublicOrigin);
  }
  try {
    const reqUrl = new URL(request.url);
    if (reqUrl.protocol === "https:" || reqUrl.protocol === "http:") {
      allowedOrigins.add(reqUrl.origin);
    }
  } catch {
    // ignore invalid request url
  }

  if (allowedOrigins.size > 0 && !allowedOrigins.has(parsedOrigin)) {
    return NextResponse.json(
      { error: "Origem de requisição não autorizada." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  return null;
}

export function sanitizeHeaderValue(raw: string): string {
  return raw.replace(/[\r\n\u0000-\u001F\u007F-\u009F]+/g, " ").trim();
}
