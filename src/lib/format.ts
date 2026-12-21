export const BRAZILIAN_UFS = [
  { uf: "AC", label: "Acre (AC)" },
  { uf: "AL", label: "Alagoas (AL)" },
  { uf: "AP", label: "Amapá (AP)" },
  { uf: "AM", label: "Amazonas (AM)" },
  { uf: "BA", label: "Bahia (BA)" },
  { uf: "CE", label: "Ceará (CE)" },
  { uf: "DF", label: "Distrito Federal (DF)" },
  { uf: "ES", label: "Espírito Santo (ES)" },
  { uf: "GO", label: "Goiás (GO)" },
  { uf: "MA", label: "Maranhão (MA)" },
  { uf: "MT", label: "Mato Grosso (MT)" },
  { uf: "MS", label: "Mato Grosso do Sul (MS)" },
  { uf: "MG", label: "Minas Gerais (MG)" },
  { uf: "PA", label: "Pará (PA)" },
  { uf: "PB", label: "Paraíba (PB)" },
  { uf: "PR", label: "Paraná (PR)" },
  { uf: "PE", label: "Pernambuco (PE)" },
  { uf: "PI", label: "Piauí (PI)" },
  { uf: "RJ", label: "Rio de Janeiro (RJ)" },
  { uf: "RN", label: "Rio Grande do Norte (RN)" },
  { uf: "RS", label: "Rio Grande do Sul (RS)" },
  { uf: "RO", label: "Rondônia (RO)" },
  { uf: "RR", label: "Roraima (RR)" },
  { uf: "SC", label: "Santa Catarina (SC)" },
  { uf: "SP", label: "São Paulo (SP)" },
  { uf: "SE", label: "Sergipe (SE)" },
  { uf: "TO", label: "Tocantins (TO)" },
] as const;

export const VALID_UF_SET = new Set<string>(BRAZILIAN_UFS.map((item) => item.uf));

export function formatCentsToBrl(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(safe / 100);
}

export function slugifyText(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeSensoryNoteNames(notes: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of notes) {
    const cleaned = raw.trim().replace(/\s+/g, " ");
    if (!cleaned) continue;
    const slug = slugifyText(cleaned);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    result.push(capitalized);
  }

  return result;
}

export function normalizeWhatsappDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  return `55${digits}`;
}

export function buildWhatsappOrderLink(params: {
  whatsapp: string;
  customerName: string;
  checkoutUrl: string;
  shippingCents: number;
  totalCents: number;
}): string {
  const digits = normalizeWhatsappDigits(params.whatsapp);
  const message =
    `Olá ${params.customerName}! Tudo bem? Aqui é do Movimento Café Zen.\n\n` +
    `Já calculamos o frete do seu pedido (${formatCentsToBrl(params.shippingCents)}).\n` +
    `Valor total com frete: ${formatCentsToBrl(params.totalCents)}.\n\n` +
    `Acesse seu checkout pronto para concluir o pagamento via Pix:\n${params.checkoutUrl}`;

  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
