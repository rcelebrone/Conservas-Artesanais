import { describe, it, expect, vi, beforeEach } from "vitest";

const mockPrisma = vi.hoisted(() => ({
  systemSetting: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
}));

const mockGetAdminSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/admin-auth", () => ({ getAdminSession: mockGetAdminSession }));

import { GET, PUT } from "@/app/api/admin/settings/route";
import { formatCentsToBrl, normalizeSensoryNoteNames, normalizeWhatsappDigits, slugifyText } from "@/lib/format";
import { fetchAdminJson } from "@/lib/admin-client";
import { getSystemSettings } from "@/services/settings-service";

describe("Admin Settings API & Format Helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejeita GET e PUT /api/admin/settings sem sessão admin", async () => {
    mockGetAdminSession.mockResolvedValueOnce(null);
    const getRes = await GET();
    expect(getRes.status).toBe(401);

    mockGetAdminSession.mockResolvedValueOnce(null);
    const putRes = await PUT(
      new Request("https://conservasartesanais.com.br/api/admin/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          origin: "https://conservasartesanais.com.br",
        },
        body: JSON.stringify({}),
      })
    );
    expect(putRes.status).toBe(401);
  });

  it("retorna e atualiza configurações de frete e contato via /api/admin/settings", async () => {
    mockGetAdminSession.mockResolvedValue({ sub: "adm_1", email: "admin@test.com" });
    mockPrisma.systemSetting.findUnique.mockResolvedValueOnce({
      shippingOriginCep: "12940972",
      shippingOriginAddress: "R. João Pires, 39",
      contactEmail: "contato@conservasartesanais.com.br",
      updatedAt: new Date("2026-12-18T00:00:00.000Z"),
    });

    const getRes = await GET();
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { settings: { shippingOriginCep: string } };
    expect(getBody.settings.shippingOriginCep).toBe("12940972");

    const badPut = await PUT(
      new Request("https://conservasartesanais.com.br/api/admin/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          origin: "https://conservasartesanais.com.br",
        },
        body: JSON.stringify({ shippingOriginCep: "123", shippingOriginAddress: "a", contactEmail: "x" }),
      })
    );
    expect(badPut.status).toBe(400);

    mockPrisma.systemSetting.upsert.mockResolvedValueOnce({
      shippingOriginCep: "12940000",
      shippingOriginAddress: "Rua das Conservas, 100 - Atibaia/SP",
      contactEmail: "contato@conservasartesanais.com.br",
      updatedAt: new Date("2026-12-18T00:00:00.000Z"),
    });

    const okPut = await PUT(
      new Request("https://conservasartesanais.com.br/api/admin/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          origin: "https://conservasartesanais.com.br",
        },
        body: JSON.stringify({
          shippingOriginCep: "12940-000",
          shippingOriginAddress: "Rua das Conservas, 100 - Atibaia/SP",
          contactEmail: "contato@conservasartesanais.com.br",
        }),
      })
    );
    expect(okPut.status).toBe(200);
    const okBody = (await okPut.json()) as { settings: { shippingOriginCep: string } };
    expect(okBody.settings.shippingOriginCep).toBe("12940000");
  });

  it("formata moeda BRL, normaliza dígitos de WhatsApp e trata fallback de settings", async () => {
    expect(formatCentsToBrl(3200)).toContain("32,00");
    expect(formatCentsToBrl(Number.NaN)).toContain("0,00");
    expect(normalizeWhatsappDigits("(11) 99999-8888")).toBe("5511999998888");
    expect(normalizeWhatsappDigits("5511999998888")).toBe("5511999998888");
    expect(normalizeWhatsappDigits("123")).toBe("55123");
    expect(normalizeWhatsappDigits("")).toBe("");

    mockPrisma.systemSetting.findUnique.mockRejectedValueOnce(new Error("DB offline"));
    const fallback = await getSystemSettings();
    expect(fallback.shippingOriginCep).toBe("12940972");

    expect(slugifyText("Pimenta Biquinho!")).toBe("pimenta-biquinho");
    expect(normalizeSensoryNoteNames(["alho", "Alho", "  ", "oregano"])).toEqual([
      "Alho",
      "Oregano",
    ]);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Falha" }), { status: 400 })
      )
      .mockRejectedValueOnce(new Error("Network error"));

    const failHttp = await fetchAdminJson("/api/admin/test");
    expect(failHttp).toEqual({ ok: false, status: 400, error: "Falha" });

    const failNet = await fetchAdminJson("/api/admin/test", {}, "Offline");
    expect(failNet).toEqual({ ok: false, status: 0, error: "Offline" });
    fetchSpy.mockRestore();
  });
});
