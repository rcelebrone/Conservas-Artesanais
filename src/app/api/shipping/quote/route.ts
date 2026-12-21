import { NextResponse } from "next/server";
import { shippingQuoteSchema } from "@/lib/validators";
import { quoteCorreiosShipping } from "@/services/shipping-service";
import {
  NO_STORE_HEADERS,
  extractTrustedClientIp,
  readJsonBodyWithLimit,
  sanitizeProviderLogText,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_QUOTE_BODY_BYTES = 16 * 1024;

export async function POST(request: Request) {
  const ip = extractTrustedClientIp(request);
  const rl = checkRateLimit(`shipping:quote:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas consultas de frete. Aguarde alguns segundos." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) },
      }
    );
  }

  const parsedBody = await readJsonBodyWithLimit(request, MAX_QUOTE_BODY_BYTES, {
    requireJsonContentType: true,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const validated = shippingQuoteSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0]?.message ?? "Dados de cotação inválidos.";
    return NextResponse.json(
      { error: firstIssue },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const quote = await quoteCorreiosShipping(validated.data);
    return NextResponse.json(quote, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.warn(
      "[api/shipping/quote] Erro ao cotar frete:",
      sanitizeProviderLogText(err instanceof Error ? err.message : "erro")
    );
    return NextResponse.json(
      { error: "Não foi possível calcular o frete no momento." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
