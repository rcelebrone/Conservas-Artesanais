import nodemailer from "nodemailer";
import { formatCentsToBrl, normalizeWhatsappDigits } from "@/lib/format";
import { sanitizeHeaderValue, sanitizeProviderLogText } from "@/lib/http";

export interface EmailMessage {
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}

export function isSmtpConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(
    env.SMTP_HOST?.trim() &&
      env.SMTP_USER?.trim() &&
      env.SMTP_PASS?.trim() &&
      !env.SMTP_PASS.trim().startsWith("sua-")
  );
}

export function getAdminNotificationEmail(
  env: Record<string, string | undefined> = process.env
): string {
  return (
    env.ADMIN_NOTIFICATION_EMAIL ??
    env.ADMIN_EMAIL ??
    env.SMTP_USER ??
    "contato@conservasartesanais.com.br"
  ).trim();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendEmail(
  message: EmailMessage,
  env: Record<string, string | undefined> = process.env
): Promise<{ sent: boolean; skipped?: boolean }> {
  if (!isSmtpConfigured(env)) {
    if (env.NODE_ENV !== "production") {
      console.warn("[mailer] SMTP não configurado em ambiente local — envio ignorado.");
      return { sent: false, skipped: true };
    }
    throw new Error("SMTP não configurado para envio de e-mail.");
  }

  const port = Number(env.SMTP_PORT ?? "465");
  const secure = env.SMTP_SECURE ? env.SMTP_SECURE === "true" : port === 465;

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST!.trim(),
    port,
    secure,
    auth: {
      user: env.SMTP_USER!.trim(),
      pass: env.SMTP_PASS!.trim(),
    },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 10_000,
  });

  const from = sanitizeHeaderValue(
    env.SMTP_FROM?.trim() || `Conservas Artesanais <${env.SMTP_USER!.trim()}>`
  );
  const to = sanitizeHeaderValue(message.to);
  const subject = sanitizeHeaderValue(message.subject);
  const replyTo = message.replyTo ? sanitizeHeaderValue(message.replyTo) : undefined;

  await transporter.sendMail({
    from,
    to,
    ...(replyTo ? { replyTo } : {}),
    subject,
    text: message.text,
    html: message.html,
  });

  return { sent: true };
}

export async function sendAdminOtpEmail(
  toEmail: string,
  otpCode: string
): Promise<{ sent: boolean; skipped?: boolean }> {
  return sendEmail({
    to: toEmail,
    subject: "Código de verificação (2FA) — Conservas Artesanais",
    text: `Seu código de verificação para acessar /gerenciar-conservas é: ${otpCode}\nEste código expira em 5 minutos.`,
    html: `
      <div style="font-family: Georgia, serif; max-width: 520px; margin: 0 auto; color: #031C2E; background: #FAF7F2; padding: 24px; border-radius: 12px; border: 1px solid #E4D9C5;">
        <h2 style="margin: 0 0 12px; color: #031C2E;">Conservas Artesanais — Acesso Administrativo</h2>
        <p style="font-family: sans-serif; font-size: 14px; line-height: 1.5;">
          Utilize o código de 6 dígitos abaixo para concluir seu login em <strong>/gerenciar-conservas</strong>:
        </p>
        <div style="font-family: monospace; font-size: 32px; letter-spacing: 6px; font-weight: bold; text-align: center; background: #FFFEFA; border: 1px solid #9C7225; border-radius: 8px; padding: 16px; margin: 20px 0; color: #031C2E;">
          ${escapeHtml(otpCode)}
        </div>
        <p style="font-family: sans-serif; font-size: 12px; color: #5B6470;">
          Válido por 5 minutos. Se você não solicitou este acesso, ignore esta mensagem.
        </p>
      </div>
    `,
  });
}

export interface AdminTemporaryPasswordEmailParams {
  to: string;
  name?: string | null;
  temporaryPassword: string;
  loginUrl: string;
  mode?: "created" | "reset";
}

export async function sendAdminTemporaryPasswordEmail(
  params: AdminTemporaryPasswordEmailParams
): Promise<{ sent: boolean; skipped?: boolean }> {
  const safeName = escapeHtml(params.name?.trim() || "Administrador(a)");
  const safeEmail = escapeHtml(params.to);
  const safePass = escapeHtml(params.temporaryPassword);
  const safeUrl = escapeHtml(params.loginUrl);
  const isReset = params.mode === "reset";
  const actionLabel = isReset
    ? "Sua senha de acesso administrativo foi redefinida"
    : "Seu acesso administrativo foi criado";

  return sendEmail({
    to: params.to,
    subject: isReset
      ? "Nova senha temporária — Conservas Artesanais"
      : "Acesso administrativo criado — Conservas Artesanais",
    text: `${actionLabel}.\n\nE-mail: ${params.to}\nSenha temporária: ${params.temporaryPassword}\nAcesse: ${params.loginUrl}`,
    html: `
      <div style="font-family: Georgia, serif; max-width: 540px; margin: 0 auto; color: #031C2E; background: #FAF7F2; padding: 24px; border-radius: 12px; border: 1px solid #E4D9C5;">
        <h2 style="margin: 0 0 12px; color: #031C2E;">Conservas Artesanais — Painel Administrativo</h2>
        <p style="font-family: sans-serif; font-size: 14px; line-height: 1.5;">
          Olá, <strong>${safeName}</strong>. ${escapeHtml(actionLabel)}.
        </p>
        <div style="font-family: sans-serif; font-size: 14px; background: #FFFEFA; border: 1px solid #E4D9C5; border-radius: 8px; padding: 14px; margin: 16px 0;">
          <p style="margin: 4px 0;"><strong>E-mail:</strong> ${safeEmail}</p>
          <p style="margin: 4px 0;"><strong>Senha temporária:</strong> <code style="font-size: 15px; background: #FAF7F2; padding: 2px 6px; border-radius: 4px;">${safePass}</code></p>
        </div>
        <p style="font-family: sans-serif; font-size: 14px;">
          <a href="${safeUrl}" style="display: inline-block; background: #031C2E; color: #FFFEFA; padding: 10px 18px; border-radius: 8px; text-decoration: none;">
            Acessar /gerenciar-conservas
          </a>
        </p>
      </div>
    `,
  });
}

export interface OrderEmailPayload {
  id: string;
  status: string;
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
  shippingCep: string;
  shippingAddress: string;
  shippingNeighborhood: string;
  shippingCity: string;
  shippingUf: string;
  subtotalCents: number;
  shippingCents: number | null;
  shippingCarrier?: string | null;
  shippingService?: string | null;
  shippingDeliveryDays?: number | null;
  totalCents: number | null;
  checkoutUrl: string;
  adminEmailOverride?: string | null;
  replyToEmail?: string | null;
  items: Array<{ productName: string; quantity: number; unitPriceCents: number }>;
}

export async function sendAdminOrderNotificationEmail(
  order: OrderEmailPayload
): Promise<void> {
  const adminEmail =
    (order.adminEmailOverride?.trim() && sanitizeHeaderValue(order.adminEmailOverride)) ||
    getAdminNotificationEmail();
  const isPendingShipping = order.status === "AWAITING_SHIPPING";
  const isPaid = order.status === "PAID";

  const subject = isPaid
    ? `[Conservas Artesanais] Pedido PAGO #${order.id.slice(-6).toUpperCase()} — ${order.customerName}`
    : isPendingShipping
      ? `[Conservas Artesanais] Novo pedido aguardando frete #${order.id.slice(-6).toUpperCase()}`
      : `[Conservas Artesanais] Novo pedido #${order.id.slice(-6).toUpperCase()} — ${order.customerName}`;

  const itemsText = order.items
    .map(
      (item) =>
        `- ${item.quantity}x ${item.productName} (${formatCentsToBrl(
          item.unitPriceCents * item.quantity
        )})`
    )
    .join("\n");

  const itemsHtml = order.items
    .map(
      (item) =>
        `<li>${item.quantity}x <strong>${escapeHtml(item.productName)}</strong> — ${formatCentsToBrl(
          item.unitPriceCents * item.quantity
        )}</li>`
    )
    .join("");

  const shippingLabel =
    order.shippingCents !== null
      ? `${formatCentsToBrl(order.shippingCents)}${
          order.shippingCarrier && order.shippingService
            ? ` (${order.shippingCarrier} ${order.shippingService}${
                order.shippingDeliveryDays ? ` - ${order.shippingDeliveryDays} dia(s) úteis` : ""
              })`
            : ""
        }`
      : "A definir pelo administrador";

  const totalLabel =
    order.totalCents !== null ? formatCentsToBrl(order.totalCents) : "Aguardando frete";

  const whatsappDigits = normalizeWhatsappDigits(order.customerWhatsapp);
  const whatsappLink = whatsappDigits ? `https://wa.me/55${whatsappDigits}` : "";

  try {
    await sendEmail({
      to: adminEmail,
      replyTo: order.replyToEmail ?? undefined,
      subject,
      text: [
        `Pedido #${order.id}`,
        `Status: ${order.status}`,
        `Cliente: ${order.customerName} (${order.customerEmail})`,
        `WhatsApp: ${order.customerWhatsapp}`,
        `Endereço: ${order.shippingAddress}, ${order.shippingNeighborhood}, ${order.shippingCity}/${order.shippingUf} - CEP ${order.shippingCep}`,
        "",
        "Itens:",
        itemsText,
        "",
        `Subtotal: ${formatCentsToBrl(order.subtotalCents)}`,
        `Frete: ${shippingLabel}`,
        `Total: ${totalLabel}`,
        `Link do pedido: ${order.checkoutUrl}`,
      ].join("\n"),
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #031C2E; background: #FAF7F2; padding: 24px; border-radius: 12px; border: 1px solid #E4D9C5;">
          <h2 style="font-family: Georgia, serif; margin-top: 0; color: #031C2E;">
            Conservas Artesanais — Pedido #${escapeHtml(order.id.slice(-6).toUpperCase())}
          </h2>
          <p><strong>Status:</strong> ${escapeHtml(order.status)}</p>
          <p>
            <strong>Cliente:</strong> ${escapeHtml(order.customerName)} (${escapeHtml(order.customerEmail)})<br/>
            <strong>WhatsApp:</strong> ${escapeHtml(order.customerWhatsapp)}
            ${whatsappLink ? ` — <a href="${escapeHtml(whatsappLink)}">Abrir WhatsApp</a>` : ""}
          </p>
          <p>
            <strong>Entrega:</strong> ${escapeHtml(order.shippingAddress)}, ${escapeHtml(order.shippingNeighborhood)}<br/>
            ${escapeHtml(order.shippingCity)}/${escapeHtml(order.shippingUf)} — CEP ${escapeHtml(order.shippingCep)}
          </p>
          <ul>${itemsHtml}</ul>
          <p>
            <strong>Subtotal:</strong> ${formatCentsToBrl(order.subtotalCents)}<br/>
            <strong>Frete:</strong> ${escapeHtml(shippingLabel)}<br/>
            <strong>Total:</strong> ${escapeHtml(totalLabel)}
          </p>
          <p>
            <a href="${escapeHtml(order.checkoutUrl)}" style="display: inline-block; background: #031C2E; color: #FFFEFA; padding: 10px 18px; border-radius: 8px; text-decoration: none;">
              Ver Pedido
            </a>
          </p>
        </div>
      `,
    });
  } catch (err) {
    console.warn(
      "[mailer] Falha ao enviar e-mail de notificação ao admin:",
      sanitizeProviderLogText(err instanceof Error ? err.message : "erro")
    );
  }
}

export async function sendCustomerShippingReadyEmail(
  order: OrderEmailPayload
): Promise<void> {
  try {
    await sendEmail({
      to: order.customerEmail,
      replyTo: order.replyToEmail ?? undefined,
      subject: `Frete calculado — Finalize seu pedido #${order.id.slice(-6).toUpperCase()} na Conservas Artesanais`,
      text: [
        `Olá, ${order.customerName}!`,
        `O frete do seu pedido na Conservas Artesanais foi definido: ${
          order.shippingCents !== null ? formatCentsToBrl(order.shippingCents) : ""
        }.`,
        `Total com frete: ${order.totalCents !== null ? formatCentsToBrl(order.totalCents) : ""}.`,
        `Acesse o link abaixo para gerar o Pix e concluir seu pedido:`,
        order.checkoutUrl,
      ].join("\n\n"),
      html: `
        <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; color: #031C2E; background: #FAF7F2; padding: 24px; border-radius: 12px; border: 1px solid #E4D9C5;">
          <h2 style="font-family: Georgia, serif; margin-top: 0; color: #031C2E;">Conservas Artesanais</h2>
          <p>Olá, <strong>${escapeHtml(order.customerName)}</strong>!</p>
          <p>O valor do frete do seu pedido foi atualizado e ele já está pronto para pagamento via Pix.</p>
          <p>
            <strong>Frete:</strong> ${order.shippingCents !== null ? formatCentsToBrl(order.shippingCents) : "—"}<br/>
            <strong>Total:</strong> ${order.totalCents !== null ? formatCentsToBrl(order.totalCents) : "—"}
          </p>
          <p>
            <a href="${escapeHtml(order.checkoutUrl)}" style="display: inline-block; background: #9C7225; color: #FFFEFA; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: bold;">
              Pagar com Pix
            </a>
          </p>
        </div>
      `,
    });
  } catch (err) {
    console.warn(
      "[mailer] Falha ao enviar e-mail ao cliente:",
      sanitizeProviderLogText(err instanceof Error ? err.message : "erro")
    );
  }
}

export interface CustomerInPersonPurchaseEmailParams {
  id: string;
  customerName: string;
  customerEmail: string;
  subtotalCents: number;
  totalCents: number;
  storeUrl: string;
  replyToEmail?: string | null;
  items: Array<{ productName: string; quantity: number; unitPriceCents: number }>;
}

export async function sendCustomerInPersonPurchaseEmail(
  params: CustomerInPersonPurchaseEmailParams
): Promise<{ sent: boolean; skipped?: boolean }> {
  const itemsText = params.items
    .map(
      (item) =>
        `- ${item.quantity}x ${item.productName} (${formatCentsToBrl(
          item.unitPriceCents * item.quantity
        )})`
    )
    .join("\n");

  const itemsHtml = params.items
    .map(
      (item) =>
        `<li>${item.quantity}x <strong>${escapeHtml(item.productName)}</strong> — ${formatCentsToBrl(
          item.unitPriceCents * item.quantity
        )}</li>`
    )
    .join("");

  return sendEmail({
    to: params.customerEmail,
    replyTo: params.replyToEmail ?? undefined,
    subject: `Comprovante de compra presencial #${params.id.slice(-6).toUpperCase()} — Conservas Artesanais`,
    text: [
      `Olá, ${params.customerName}!`,
      `Registramos sua compra presencial na Conservas Artesanais.`,
      "",
      "Itens:",
      itemsText,
      "",
      `Total pago: ${formatCentsToBrl(params.totalCents)}`,
      `Conheça nossos outros sabores: ${params.storeUrl}`,
    ].join("\n"),
    html: `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; color: #031C2E; background: #FAF7F2; padding: 24px; border-radius: 12px; border: 1px solid #E4D9C5;">
        <h2 style="font-family: Georgia, serif; margin-top: 0; color: #031C2E;">Conservas Artesanais</h2>
        <p>Olá, <strong>${escapeHtml(params.customerName)}</strong>!</p>
        <p>Obrigado pela sua compra presencial! Segue o resumo do seu pedido:</p>
        <ul>${itemsHtml}</ul>
        <p><strong>Total pago:</strong> ${formatCentsToBrl(params.totalCents)}</p>
        <p>
          <a href="${escapeHtml(params.storeUrl)}" style="display: inline-block; background: #031C2E; color: #FFFEFA; padding: 10px 18px; border-radius: 8px; text-decoration: none;">
            Visitar Conservas Artesanais
          </a>
        </p>
      </div>
    `,
  });
}
