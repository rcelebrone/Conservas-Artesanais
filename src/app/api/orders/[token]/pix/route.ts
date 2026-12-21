import { NextResponse } from "next/server";
import { generatePixForReadyOrder, OrderServiceError } from "@/services/order-service";
import {
  NO_STORE_HEADERS,
  extractTrustedClientIp,
  sanitizeProviderLogText,
} from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const ip = extractTrustedClientIp(request);
  const rl = checkRateLimit(`orders:pix:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de geração de Pix. Aguarde alguns segundos." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) },
      }
    );
  }

  const { token } = await context.params;
  try {
    const order = await generatePixForReadyOrder(token);
    return NextResponse.json({ order }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof OrderServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    console.error(
      "[api/orders/[token]/pix] erro:",
      sanitizeProviderLogText(err instanceof Error ? err.message : "erro")
    );
    return NextResponse.json(
      { error: "Não foi possível gerar o QR Code Pix." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
